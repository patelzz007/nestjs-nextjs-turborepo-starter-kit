import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PgConnection, PgRow } from "@kit/pg-backup";
import { PgRestoreDrillAdapter, restoreDrillDatabaseName } from "../pg-restore-drill.adapter";

/** Owner read/write/execute, group and others read/execute: a script `spawn` can run. */
const EXECUTABLE = 0o755;
const NOW = 1_700_000_000_000;

/** Answers each query by the first rule whose text the SQL contains; records the SQL and the connection strings. */
class ScriptedPg {
	public readonly opened: string[] = [];
	public readonly queries: string[] = [];
	public ended = 0;

	public constructor(private readonly rules: readonly (readonly [string, readonly PgRow[]])[]) {}

	public connect = (connectionString: string): PgConnection => {
		this.opened.push(connectionString);
		return {
			connect: (): Promise<undefined> => Promise.resolve(undefined),
			query: (text: string): Promise<{ readonly rows: readonly PgRow[] }> => {
				this.queries.push(text);
				const [, rows] = this.rules.find(([fragment]: readonly [string, readonly PgRow[]]): boolean => text.includes(fragment)) ?? ["", []];
				return Promise.resolve({ rows });
			},
			end: (): Promise<void> => {
				this.ended += 1;
				return Promise.resolve();
			},
		};
	};
}

let bin: string;

/** Puts a fake command (a `/bin/sh` script, using shell builtins only) on the adapters' search path. */
async function tool(name: string, body: string): Promise<void> {
	await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: EXECUTABLE });
}

beforeEach(async () => {
	bin = await mkdtemp(join(tmpdir(), "backup-tools-"));
});

afterEach(async () => {
	await rm(bin, { recursive: true, force: true });
});

// `pgConnection` and `pg_dump` itself are `@kit/pg-backup`'s tests; this file covers the API's restore drill.

describe("PgRestoreDrillAdapter", () => {
	const DRILL_URL = "postgresql://drill:secret@localhost:5432/postgres";
	const DATABASE = restoreDrillDatabaseName(NOW);
	const TABLES: readonly string[] = Object.values(Prisma.ModelName);
	const ROWS_PER_TABLE = 2;
	/** The drill login's connection, and the restored copy's. */
	const CONNECTIONS_PER_DRILL = 2;
	/** `pg_restore` that reads the whole dump and succeeds. */
	const RESTORES = "while read -r line; do :; done\nexit 0";

	function healthy(overrides: readonly (readonly [string, readonly PgRow[]])[] = []): ScriptedPg {
		return new ScriptedPg([
			...overrides,
			["information_schema.tables", TABLES.map((table: string): PgRow => ({ table_name: table }))],
			["count(*)", [{ count: String(ROWS_PER_TABLE) }]],
			["pg_class", TABLES.map((table: string): PgRow => ({ relname: table, relrowsecurity: true, relforcerowsecurity: true }))],
			["_prisma_migrations", [{ migration_name: "20261201000000_latest" }]],
		]);
	}

	function drill(pg: ScriptedPg, url: string | null = DRILL_URL): PgRestoreDrillAdapter {
		return new PgRestoreDrillAdapter(url, bin, (): number => NOW, pg.connect);
	}

	it("names its throwaway database by the time", () => {
		expect(DATABASE).toBe(`restore_drill_${String(NOW)}`);
	});

	it("is ready only with the drill login, and reports the missing login instead of restoring", async () => {
		expect(drill(healthy(), null).availability()).toStrictEqual({ ready: false, reason: "RESTORE_DRILL_DATABASE_URL is not set" });
		expect(drill(healthy()).availability()).toStrictEqual({ ready: true });
		await expect(drill(healthy(), null).restoreAndCheck(Readable.from(["dump"]))).resolves.toStrictEqual({
			tablesChecked: 0,
			rowsRestored: 0,
			migration: null,
			failures: ["RESTORE_DRILL_DATABASE_URL is not set"],
		});
	});

	it("restores into a fresh database, checks every table, its rows, row-level security and the migration, then drops it", async () => {
		await tool("pg_restore", RESTORES);
		const pg = healthy();

		await expect(drill(pg).restoreAndCheck(Readable.from(["line one\n", "line two\n"]))).resolves.toStrictEqual({
			tablesChecked: TABLES.length,
			rowsRestored: ROWS_PER_TABLE * TABLES.length,
			migration: "20261201000000_latest",
			failures: [],
		});
		const [created, ...later] = pg.queries;
		expect(pg.opened).toStrictEqual([DRILL_URL, `postgresql://drill:secret@localhost:5432/${DATABASE}`]);
		expect(created).toBe(`CREATE DATABASE "${DATABASE}"`);
		expect(later.pop()).toBe(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
		expect(pg.ended).toBe(CONNECTIONS_PER_DRILL);
	});

	it("lists every failed check: missing tables, no rows, unprotected tables and no finished migration", async () => {
		await tool("pg_restore", RESTORES);
		const [first, second, ...rest] = TABLES;
		const pg = new ScriptedPg([
			["information_schema.tables", rest.map((table: string): PgRow => ({ table_name: table }))],
			["count(*)", [{ count: "0" }]],
			[
				"pg_class",
				[
					{ relname: second ?? "", relrowsecurity: true, relforcerowsecurity: false },
					...rest.map((table: string): PgRow => ({ relname: table, relrowsecurity: false, relforcerowsecurity: true })),
				],
			],
		]);

		const checks = await drill(pg).restoreAndCheck(Readable.from(["dump\n"]));

		expect(checks).toStrictEqual({
			tablesChecked: rest.length,
			rowsRestored: 0,
			migration: null,
			failures: [
				`Tables missing from the restored copy: ${String(first)}, ${String(second)}`,
				"The restored copy holds no rows.",
				`Row-level security isn't enabled and forced on: ${TABLES.join(", ")}`,
				"The restored copy has no finished migration.",
			],
		});
	});

	it("reports pg_restore's error output, its exit code, or that it could not start, and still drops the database", async () => {
		await tool("pg_restore", `while read -r line; do :; done\necho "  pg_restore: error: could not execute query  " >&2\nexit 1`);
		const failing = healthy();
		await expect(drill(failing).restoreAndCheck(Readable.from(["dump\n"]))).resolves.toStrictEqual({
			tablesChecked: 0,
			rowsRestored: 0,
			migration: null,
			failures: ["pg_restore failed: pg_restore: error: could not execute query"],
		});
		expect([...failing.queries].pop()).toBe(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);

		await tool("pg_restore", "while read -r line; do :; done\nexit 3");
		await expect(drill(healthy()).restoreAndCheck(Readable.from(["dump\n"]))).resolves.toMatchObject({ failures: ["pg_restore failed: exited with 3"] });

		await rm(join(bin, "pg_restore"));
		await expect(drill(healthy()).restoreAndCheck(Readable.from(["dump\n"]))).resolves.toMatchObject({ failures: ["pg_restore failed: spawn pg_restore ENOENT"] });
	});

	/** A backup download that breaks before its first byte. */
	function brokenDump(): Readable {
		return new Readable({
			read(): void {
				this.destroy(new Error("object storage dropped the connection"));
			},
		});
	}

	it("fails the drill (never the process) when the dump stream breaks, even if pg_restore exits cleanly on the cut input", async () => {
		await tool("pg_restore", RESTORES);
		await expect(drill(healthy()).restoreAndCheck(brokenDump())).resolves.toMatchObject({
			failures: ["pg_restore failed: feeding pg_restore failed: object storage dropped the connection"],
		});

		await tool("pg_restore", "while read -r line; do :; done\nexit 4");
		await expect(drill(healthy()).restoreAndCheck(brokenDump())).resolves.toMatchObject({
			failures: ["pg_restore failed: feeding pg_restore failed: object storage dropped the connection"],
		});
	});
});
