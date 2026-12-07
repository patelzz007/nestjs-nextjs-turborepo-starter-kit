import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";

import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { pgConnection, PgDump, type PgConnection, type PgRow } from "../index";

/** Owner read/write/execute, group and others read/execute: a script `spawn` can run. */
const EXECUTABLE = 0o755;
const LOCAL_URL = "postgresql://backup:secret@localhost:5432/app";
const REMOTE_URL = "postgresql://backup:secret@db.example.com:25060/app";
const IMAGE = "postgres:18";
const SERVER_18 = { serverVersion: "18.1", serverVersionNum: "180001" };
const UNAVAILABLE = "BACKUP_DATABASE_URL is not set — create the backup login first";

/** Answers each query by the first rule whose text the SQL contains; records the connection strings. */
class ScriptedPg {
	public readonly opened: string[] = [];

	public ended = 0;

	private readonly _rules: readonly (readonly [string, readonly PgRow[]])[];

	public constructor(rules: readonly (readonly [string, readonly PgRow[]])[]) {
		this._rules = rules;
	}

	public readonly connect = (connectionString: string): PgConnection => {
		this.opened.push(connectionString);
		return {
			connect: (): Promise<undefined> => Promise.resolve(undefined),
			query: (text: string): Promise<{ readonly rows: readonly PgRow[] }> => {
				const [, rows] = this._rules.find(([fragment]: readonly [string, readonly PgRow[]]): boolean => text.includes(fragment)) ?? ["", []];
				return Promise.resolve({ rows });
			},
			end: (): Promise<void> => {
				this.ended += 1;
				return Promise.resolve();
			},
		};
	};
}

/** The whole output of a stream, as text. */
function text(stream: Readable): Promise<string> {
	return new Promise((resolve, reject): void => {
		const chunks: Buffer[] = [];
		stream.on("data", (chunk: Buffer): void => {
			chunks.push(chunk);
		});
		stream.once("end", (): void => {
			resolve(Buffer.concat(chunks).toString());
		});
		stream.once("error", reject);
	});
}

let bin: string;

/** Puts a fake command (a `/bin/sh` script, shell builtins only) on the search path. */
async function tool(name: string, body: string): Promise<void> {
	await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: EXECUTABLE });
}

/** `pg_dump --version` answers `version`; a dump prints the host it was given. */
function pgDumpScript(version: string): string {
	return `if [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\nprintf 'local:%s' "$PGHOST"`;
}

/** `docker run … pg_dump --version` answers a version; a dump prints the host and the arguments. */
const DOCKER = `case "$*" in *--version*) echo "pg_dump (PostgreSQL) 18.2"; exit 0;; esac\nprintf 'docker:%s|%s' "$PGHOST" "$*"`;

beforeEach(async () => {
	bin = await mkdtemp(join(tmpdir(), "pg-backup-"));
});

afterEach(async () => {
	await rm(bin, { recursive: true, force: true });
});

describe("pgConnection", () => {
	it("is a pg client for the URL, not yet connected", () => {
		expect(pgConnection(LOCAL_URL)).toBeInstanceOf(Client);
	});
});

describe("PgDump", () => {
	function dumper(url: string | null, pg: ScriptedPg = new ScriptedPg([["server_version", [SERVER_18]]])): PgDump {
		return new PgDump({ url, unavailableReason: UNAVAILABLE, dockerImage: IMAGE, searchPath: bin, connect: pg.connect });
	}

	it("is ready only with a backup login, and refuses to dump without one, with the product's reason", async () => {
		expect(dumper(null).availability()).toStrictEqual({ ready: false, reason: UNAVAILABLE });
		expect(dumper(LOCAL_URL).availability()).toStrictEqual({ ready: true });
		await expect(dumper(null).versions()).rejects.toThrow(UNAVAILABLE);
		await expect(dumper(null).dump()).rejects.toThrow(UNAVAILABLE);
	});

	it("defaults to a pg client when no connection factory is given", () => {
		expect(new PgDump({ url: LOCAL_URL, unavailableReason: UNAVAILABLE, dockerImage: IMAGE, searchPath: bin }).availability()).toStrictEqual({ ready: true });
	});

	it("runs the installed pg_dump when it is at least the server's major, with the connection in PG* variables", async () => {
		await tool("pg_dump", pgDumpScript("pg_dump (PostgreSQL) 18.1"));
		const pg = new ScriptedPg([["server_version", [SERVER_18]]]);

		await expect(dumper(LOCAL_URL, pg).versions()).resolves.toStrictEqual({ pgDumpVersion: "pg_dump (PostgreSQL) 18.1", serverVersion: "18.1" });
		const running = await dumper(LOCAL_URL, pg).dump();
		const [output] = await Promise.all([text(running.stream), running.finished]);

		expect(output).toBe("local:localhost");
		expect(pg.opened).toStrictEqual([LOCAL_URL, LOCAL_URL]);
		expect(pg.ended).toBe(pg.opened.length);
	});

	it("runs the image through Docker when the installed pg_dump is older, reaching a local server through the host alias", async () => {
		await tool("pg_dump", pgDumpScript("pg_dump (PostgreSQL) 16.4"));
		await tool("docker", DOCKER);

		await expect(dumper(LOCAL_URL).versions()).resolves.toStrictEqual({ pgDumpVersion: `pg_dump (PostgreSQL) 18.2 (${IMAGE})`, serverVersion: "18.1" });
		const running = await dumper(LOCAL_URL).dump();
		const [output] = await Promise.all([text(running.stream), running.finished]);

		expect(output).toBe(
			"docker:host.docker.internal|run --rm -i --add-host=host.docker.internal:host-gateway -e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE postgres:18 pg_dump --format=custom --no-owner --no-privileges",
		);
	});

	it("keeps a remote host as it is inside the container", async () => {
		await tool("docker", DOCKER);
		const running = await dumper(REMOTE_URL).dump();
		const [output] = await Promise.all([text(running.stream), running.finished]);

		expect(output).toMatch(/^docker:db\.example\.com\|/);
	});

	it("uses the image when the installed version is unreadable, or the server's is", async () => {
		await tool("pg_dump", pgDumpScript("pg_dump, some build"));
		await tool("docker", DOCKER);

		await expect(dumper(LOCAL_URL).versions()).resolves.toStrictEqual({ pgDumpVersion: `pg_dump (PostgreSQL) 18.2 (${IMAGE})`, serverVersion: "18.1" });

		await tool("pg_dump", pgDumpScript("pg_dump (PostgreSQL) 18.1"));
		await expect(dumper(LOCAL_URL, new ScriptedPg([])).versions()).resolves.toStrictEqual({ pgDumpVersion: `pg_dump (PostgreSQL) 18.2 (${IMAGE})`, serverVersion: "" });
	});

	it("says which pg_dump it found and why Docker failed when neither can dump", async () => {
		await expect(dumper(LOCAL_URL).versions()).rejects.toThrow(
			`The installed pg_dump (none) is older than the server (18.1), and Docker could not run ${IMAGE}: spawn docker ENOENT`,
		);

		await tool("pg_dump", pgDumpScript("pg_dump (PostgreSQL) 16.4"));
		await tool("docker", `echo "Cannot connect to the Docker daemon" >&2\nexit 1`);
		await expect(dumper(LOCAL_URL).versions()).rejects.toThrow(
			"The installed pg_dump (pg_dump (PostgreSQL) 16.4) is older than the server (18.1), and Docker could not run postgres:18: Cannot connect to the Docker daemon",
		);

		await tool("docker", "exit 125");
		await expect(dumper(LOCAL_URL).versions()).rejects.toThrow("Docker could not run postgres:18: docker exited with 125");
	});

	it("rejects the dump with pg_dump's own error, or its exit code when it printed none", async () => {
		await tool("pg_dump", `if [ "$1" = "--version" ]; then echo "pg_dump (PostgreSQL) 18.1"; exit 0; fi\necho "permission denied for table secrets" >&2\nexit 1`);
		const denied = await dumper(LOCAL_URL).dump();
		await expect(Promise.all([text(denied.stream), denied.finished])).rejects.toThrow("permission denied for table secrets");

		await tool("pg_dump", `if [ "$1" = "--version" ]; then echo "pg_dump (PostgreSQL) 18.1"; exit 0; fi\nexit 2`);
		const silent = await dumper(LOCAL_URL).dump();
		await expect(Promise.all([text(silent.stream), silent.finished])).rejects.toThrow("pg_dump exited with 2");
	});
});
