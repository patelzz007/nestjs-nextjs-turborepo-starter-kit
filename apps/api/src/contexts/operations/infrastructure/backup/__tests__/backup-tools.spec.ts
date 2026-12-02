import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { Prisma } from "@prisma/client";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { streamChunkToBuffer, StreamChunkSchema } from "../../../../../platform/infrastructure/storage/utils/object-stream.util";
import { pgConnection, type PgConnection, type PgRow } from "../pg-connection";
import { PgDumpAdapter } from "../pg-dump.adapter";
import { PgRestoreDrillAdapter, restoreDrillDatabaseName } from "../pg-restore-drill.adapter";

/** Owner read/write/execute, group and others read/execute: a script `spawn` can run. */
const EXECUTABLE = 0o755;
const LOCAL_URL = "postgresql://backup:secret@localhost:5432/app";
const REMOTE_URL = "postgresql://backup:secret@db.example.com:25060/app";
const IMAGE = "postgres:18";
const NOW = 1_700_000_000_000;
const SERVER_18 = { serverVersion: "18.1", serverVersionNum: "180001" };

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

async function text(stream: Readable): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of stream) {
		chunks.push(streamChunkToBuffer(StreamChunkSchema.parse(chunk)));
	}
	return Buffer.concat(chunks).toString();
}

let bin: string;

/** Puts a fake command (a `/bin/sh` script, using shell builtins only) on the adapters' search path. */
async function tool(name: string, body: string): Promise<void> {
	await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: EXECUTABLE });
}

/** `pg_dump --version` answers `version`; a dump prints the host it was given. */
function pgDump(version: string): string {
	return `if [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\nprintf 'local:%s' "$PGHOST"`;
}

/** `docker run … pg_dump --version` answers a version; a dump prints the host and the arguments. */
const DOCKER = `case "$*" in *--version*) echo "pg_dump (PostgreSQL) 18.2"; exit 0;; esac\nprintf 'docker:%s|%s' "$PGHOST" "$*"`;

beforeEach(async () => {
	bin = await mkdtemp(join(tmpdir(), "backup-tools-"));
});

afterEach(async () => {
	await rm(bin, { recursive: true, force: true });
});

describe("pgConnection", () => {
	it("is a pg client for the URL, not yet connected", () => {
		expect(pgConnection(LOCAL_URL)).toBeInstanceOf(Client);
	});
});

describe("PgDumpAdapter", () => {
	function adapter(url: string | null, pg: ScriptedPg = new ScriptedPg([["server_version", [SERVER_18]]])): PgDumpAdapter {
		return new PgDumpAdapter(url, IMAGE, bin, pg.connect);
	}

	it("is ready only with a backup login, and refuses to dump without one", async () => {
		expect(adapter(null).availability()).toStrictEqual({
			ready: false,
			reason: "BACKUP_DATABASE_URL is not set — create the backup login with `pnpm --filter @workspace/api db:provision-backup-login`",
		});
		expect(adapter(LOCAL_URL).availability()).toStrictEqual({ ready: true });
		await expect(adapter(null).versions()).rejects.toThrow("BACKUP_DATABASE_URL is not set");
		await expect(adapter(null).dump()).rejects.toThrow("BACKUP_DATABASE_URL is not set");
	});

	it("runs the installed pg_dump when it is at least the server's major, with the connection in PG* variables", async () => {
		await tool("pg_dump", pgDump("pg_dump (PostgreSQL) 18.1"));
		const pg = new ScriptedPg([["server_version", [SERVER_18]]]);

		await expect(adapter(LOCAL_URL, pg).versions()).resolves.toStrictEqual({ pgDumpVersion: "pg_dump (PostgreSQL) 18.1", serverVersion: "18.1" });
		const running = await adapter(LOCAL_URL, pg).dump();
		const [output] = await Promise.all([text(running.stream), running.finished]);

		expect(output).toBe("local:localhost");
		expect(pg.opened).toStrictEqual([LOCAL_URL, LOCAL_URL]);
		expect(pg.ended).toBe(pg.opened.length);
	});

	it("runs the image through Docker when the installed pg_dump is older, reaching a local server through the host alias", async () => {
		await tool("pg_dump", pgDump("pg_dump (PostgreSQL) 16.4"));
		await tool("docker", DOCKER);

		await expect(adapter(LOCAL_URL).versions()).resolves.toStrictEqual({ pgDumpVersion: `pg_dump (PostgreSQL) 18.2 (${IMAGE})`, serverVersion: "18.1" });
		const running = await adapter(LOCAL_URL).dump();
		const [output] = await Promise.all([text(running.stream), running.finished]);

		expect(output).toBe(
			"docker:host.docker.internal|run --rm -i --add-host=host.docker.internal:host-gateway -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE postgres:18 pg_dump --format=custom --no-owner --no-privileges",
		);
	});

	it("keeps a remote host as it is inside the container", async () => {
		await tool("docker", DOCKER);
		const running = await adapter(REMOTE_URL).dump();
		const [output] = await Promise.all([text(running.stream), running.finished]);

		expect(output).toMatch(/^docker:db\.example\.com\|/);
	});

	it("uses the image when the installed version is unreadable, or the server's is", async () => {
		await tool("pg_dump", pgDump("pg_dump, some build"));
		await tool("docker", DOCKER);

		await expect(adapter(LOCAL_URL).versions()).resolves.toStrictEqual({ pgDumpVersion: `pg_dump (PostgreSQL) 18.2 (${IMAGE})`, serverVersion: "18.1" });

		await tool("pg_dump", pgDump("pg_dump (PostgreSQL) 18.1"));
		await expect(adapter(LOCAL_URL, new ScriptedPg([])).versions()).resolves.toStrictEqual({ pgDumpVersion: `pg_dump (PostgreSQL) 18.2 (${IMAGE})`, serverVersion: "" });
	});

	it("says which pg_dump it found and why Docker failed when neither can dump", async () => {
		await expect(adapter(LOCAL_URL).versions()).rejects.toThrow(
			`The installed pg_dump (none) is older than the server (18.1), and Docker could not run ${IMAGE}: spawn docker ENOENT`,
		);

		await tool("pg_dump", pgDump("pg_dump (PostgreSQL) 16.4"));
		await tool("docker", `echo "Cannot connect to the Docker daemon" >&2\nexit 1`);
		await expect(adapter(LOCAL_URL).versions()).rejects.toThrow(
			"The installed pg_dump (pg_dump (PostgreSQL) 16.4) is older than the server (18.1), and Docker could not run postgres:18: Cannot connect to the Docker daemon",
		);

		await tool("docker", "exit 125");
		await expect(adapter(LOCAL_URL).versions()).rejects.toThrow("Docker could not run postgres:18: docker exited with 125");
	});

	it("rejects the dump with pg_dump's own error, or its exit code when it printed none", async () => {
		await tool("pg_dump", `if [ "$1" = "--version" ]; then echo "pg_dump (PostgreSQL) 18.1"; exit 0; fi\necho "permission denied for table secrets" >&2\nexit 1`);
		const denied = await adapter(LOCAL_URL).dump();
		await expect(Promise.all([text(denied.stream), denied.finished])).rejects.toThrow("permission denied for table secrets");

		await tool("pg_dump", `if [ "$1" = "--version" ]; then echo "pg_dump (PostgreSQL) 18.1"; exit 0; fi\nexit 2`);
		const silent = await adapter(LOCAL_URL).dump();
		await expect(Promise.all([text(silent.stream), silent.finished])).rejects.toThrow("pg_dump exited with 2");
	});
});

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
