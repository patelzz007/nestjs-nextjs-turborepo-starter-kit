import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool, type QueryResult } from "pg";

import { countStatements } from "../sql-statement-counter";
import { createScratchDatabase, SCRATCH_SETUP_TIMEOUT_MS, type ScratchDatabase } from "../scratch-database";

const SMALL_PAGE = 1;
const LARGE_PAGE = 25;

/** Scratch DB creation connects to the server catalog, not the app database named in DATABASE_URL. */
function postgresAdminUrl(databaseUrl: string): string {
	const parsed = new URL(databaseUrl);
	parsed.pathname = "/postgres";
	return parsed.toString();
}

/** The server's admin URL when one answers; null when DATABASE_URL is unset or the server is down (the tests skip). */
async function reachableServer(configuredUrl: string | undefined): Promise<string | null> {
	if (configuredUrl === undefined || configuredUrl.length === 0) {
		return null;
	}
	const adminUrl = postgresAdminUrl(configuredUrl);
	const probe = new Pool({ connectionString: adminUrl });
	try {
		await probe.query("SELECT 1 AS ok");
		return adminUrl;
	} catch {
		return null;
	} finally {
		await probe.end();
	}
}

describe("sql-statement-counter", () => {
	// One scratch database for the file: the tests only read (SELECTs and an empty transaction), so none changes
	// what another sees. Each used to migrate its own, three migrations for 17 s of a 25 s suite (2026-11-22).
	let database: ScratchDatabase | null = null;

	beforeAll(async (): Promise<void> => {
		const serverUrl = await reachableServer(process.env.DATABASE_URL);
		database = serverUrl === null ? null : await createScratchDatabase(serverUrl, "sql_counter");
	}, SCRATCH_SETUP_TIMEOUT_MS);

	afterAll(async (): Promise<void> => {
		await database?.drop();
		database = null;
	});

	it("counts user SQL and ignores transaction/RLS housekeeping", async (context): Promise<void> => {
		if (database === null) {
			context.skip();
			return;
		}
		const { pool } = database;
		const userStatements = await countStatements(pool, async (): Promise<void> => {
			await pool.query("SELECT 1 AS one");
			await pool.query("SELECT 2 AS two");
		});
		expect(userStatements).toBe(2);

		const housekeepingStatements = await countStatements(pool, async (): Promise<void> => {
			await pool.query("BEGIN");
			await pool.query("COMMIT");
		});
		expect(housekeepingStatements).toBe(0);
	});

	it("never counts the app's background work on the same pool — only the measured work's own statements", async (context): Promise<void> => {
		if (database === null) {
			context.skip();
			return;
		}
		const { pool } = database;
		// Every background query is kept, so the test waits for the ones still queued on the pool before
		// afterAll ends it; one left running would reject with "Cannot use a pool after calling end".
		const backgroundQueries: Promise<QueryResult>[] = [];
		const background: NodeJS.Timeout = setInterval((): void => {
			backgroundQueries.push(pool.query("SELECT 'background' AS sweep"));
		}, 1);
		try {
			const measured = await countStatements(pool, async (): Promise<void> => {
				for (let index = 0; index < SMALL_PAGE + 2; index += 1) {
					await pool.query("SELECT pg_sleep(0.01)");
				}
			});
			expect(measured).toBe(SMALL_PAGE + 2);
			expect(backgroundQueries.length).toBeGreaterThan(0);
		} finally {
			clearInterval(background);
			await Promise.all(backgroundQueries);
		}
	});

	it("counts the same for repeated identical selects (sanity for N+1 helper)", async (context): Promise<void> => {
		if (database === null) {
			context.skip();
			return;
		}
		const { pool } = database;
		const run = async (pageSize: number): Promise<void> => {
			for (let index = 0; index < pageSize; index += 1) {
				await pool.query("SELECT $1::int AS n", [index + 1]);
			}
		};
		const oneRow = await countStatements(pool, () => run(SMALL_PAGE));
		const manyRows = await countStatements(pool, () => run(LARGE_PAGE));
		expect(manyRows).toBeGreaterThan(oneRow);
	});
});
