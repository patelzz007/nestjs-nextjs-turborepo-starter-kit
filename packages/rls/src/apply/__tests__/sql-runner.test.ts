import { afterEach, describe, expect, it, vi } from "vitest";

import {
	ALLOW_POLICY_DROPS_FLAG,
	policyDropsAllowed,
	runSqlInTransaction,
	runSqlScripts,
	SQL_SCRIPT_MAX_ATTEMPTS,
	stripPrismaQueryParams,
	UNDECLARED_POLICY_NOTICE,
	type SqlNotice,
	type SqlSessionClient,
	type SqlSessionPool,
	type SqlTransactionOptions,
} from "../sql-runner";

/** What one checked-out connection should do with the script statement. */
type ScriptOutcome = "commit" | Error;

/** A pool whose connections record every statement and fail the script as told, one outcome per attempt. */
class FakePool implements SqlSessionPool {
	public readonly statements: string[][] = [];
	public released = 0;
	public listeners = 0;

	public constructor(
		private readonly _outcomes: ScriptOutcome[],
		private readonly _notices: readonly SqlNotice[] = [],
	) {}

	public connect(): Promise<SqlSessionClient> {
		const outcome = this._outcomes.shift() ?? "commit";
		const statements: string[] = [];
		this.statements.push(statements);
		const notices = this._notices;
		const client: SqlSessionClient = {
			query: (text: string, values: string[] = []): Promise<object> => {
				statements.push([text, ...values].join(" | "));
				if (text.startsWith("CREATE") && outcome instanceof Error) {
					return Promise.reject(outcome);
				}
				return Promise.resolve({});
			},
			on: (_event: "notice", listener: (notice: SqlNotice) => void): object => {
				this.listeners += 1;
				for (const notice of notices) {
					listener(notice);
				}
				return client;
			},
			off: (): object => {
				this.listeners -= 1;
				return client;
			},
			release: (): void => {
				this.released += 1;
			},
		};
		return Promise.resolve(client);
	}
}

function pgError(code: string, message: string): Error {
	return Object.assign(new Error(message), { code });
}

const NO_WAIT: SqlTransactionOptions = { setting: "app.allow_policy_drops", value: "off", sleep: (): Promise<void> => Promise.resolve() };

afterEach(() => {
	vi.useRealTimers();
});

describe("policyDropsAllowed and stripPrismaQueryParams", () => {
	it("allows drops outside production, and in production only with the flag", () => {
		expect(policyDropsAllowed([], undefined)).toBe(true);
		expect(policyDropsAllowed([], "development")).toBe(true);
		expect(policyDropsAllowed([], "production")).toBe(false);
		expect(policyDropsAllowed([ALLOW_POLICY_DROPS_FLAG], "production")).toBe(true);
	});

	it("drops Prisma's query parameters, and leaves a plain URL alone", () => {
		expect(stripPrismaQueryParams("postgresql://u@h/db?schema=public")).toBe("postgresql://u@h/db");
		expect(stripPrismaQueryParams("postgresql://u@h/db")).toBe("postgresql://u@h/db");
	});
});

describe("runSqlInTransaction", () => {
	it("runs the script in one transaction with a lock timeout and the setting, then releases the connection", async () => {
		const pool = new FakePool(["commit"]);
		await runSqlInTransaction(pool, "CREATE POLICY p ON t;", vi.fn(), { setting: "app.allow_policy_drops", value: "on" });

		expect(pool.statements).toEqual([
			["BEGIN", "SET LOCAL lock_timeout = '10s'", "SELECT set_config($1, $2, true) | app.allow_policy_drops | on", "CREATE POLICY p ON t;", "COMMIT"],
		]);
		expect(pool.released).toBe(1);
		expect(pool.listeners).toBe(0);
	});

	it("reports the cleanup's undeclared-policy notices and nothing else", async () => {
		const log = vi.fn();
		const pool = new FakePool(["commit"], [{ message: `${UNDECLARED_POLICY_NOTICE} old on T` }, { message: "relation does not exist, skipping" }, {}]);
		await runSqlInTransaction(pool, "CREATE POLICY p ON t;", log, NO_WAIT);

		expect(log.mock.calls).toEqual([[`    ${UNDECLARED_POLICY_NOTICE} old on T`]]);
	});

	it("rolls back and retries a deadlock or lock timeout with a doubling wait, then commits", async () => {
		const log = vi.fn();
		const waits: number[] = [];
		const pool = new FakePool([pgError("40P01", "deadlock detected"), pgError("55P03", "lock timeout"), "commit"]);
		await runSqlInTransaction(pool, "CREATE POLICY p ON t;", log, {
			...NO_WAIT,
			sleep: (ms: number): Promise<void> => {
				waits.push(ms);
				return Promise.resolve();
			},
		});

		expect(waits).toEqual([500, 1000]);
		expect(pool.statements.map((attempt: string[]): string | undefined => attempt.at(-1))).toEqual(["ROLLBACK", "ROLLBACK", "COMMIT"]);
		expect(log).toHaveBeenCalledWith(expect.stringContaining("deadlock detected — retrying in 500ms (attempt 2/6)"));
		expect(pool.released).toBe(3);
	});

	it("gives up after the last attempt and raises the database's error", async () => {
		const outcomes: ScriptOutcome[] = Array.from({ length: SQL_SCRIPT_MAX_ATTEMPTS }, (): Error => pgError("40P01", "deadlock detected"));
		const pool = new FakePool(outcomes);

		await expect(runSqlInTransaction(pool, "CREATE POLICY p ON t;", vi.fn(), NO_WAIT)).rejects.toThrow("deadlock detected");
		expect(pool.statements).toHaveLength(SQL_SCRIPT_MAX_ATTEMPTS);
	});

	it("raises any other error at once: a different SQLSTATE, an error without one, or a thrown non-error", async () => {
		await expect(runSqlInTransaction(new FakePool([pgError("42501", "permission denied")]), "CREATE x;", vi.fn(), NO_WAIT)).rejects.toThrow("permission denied");
		await expect(runSqlInTransaction(new FakePool([new Error("plain")]), "CREATE x;", vi.fn(), NO_WAIT)).rejects.toThrow("plain");
	});

	it("waits on the real clock when no sleep is given", async () => {
		vi.useFakeTimers();
		const pool = new FakePool([pgError("40P01", "deadlock detected"), "commit"]);
		const run = runSqlInTransaction(pool, "CREATE POLICY p ON t;", vi.fn(), { setting: "s", value: "off" });
		await vi.advanceTimersByTimeAsync(500);
		await run;

		expect(pool.statements).toHaveLength(2);
	});
});

describe("runSqlScripts", () => {
	it("runs each script in its own transaction, in order, logging each", async () => {
		const log = vi.fn();
		const pool = new FakePool(["commit", "commit"]);
		await runSqlScripts(
			pool,
			[
				{ path: "a.sql", sql: "CREATE A;" },
				{ path: "b.sql", sql: "CREATE B;" },
			],
			log,
			NO_WAIT,
		);

		expect(log.mock.calls).toEqual([["  → a.sql"], ["  → b.sql"]]);
		expect(pool.statements.map((attempt: string[]): string | undefined => attempt.at(3))).toEqual(["CREATE A;", "CREATE B;"]);
	});
});
