// ============================================
// pg-dump.ts — `pg_dump` as the backup's own login
// ============================================
// Chooses the binary: the installed `pg_dump` when it is at least the server's major version (an older client refuses
// a newer server), otherwise the configured PostgreSQL image through Docker — never "install it with brew". The
// password never appears in a process list: the connection is passed in `PG*` environment variables, not as a URL
// argument, and Docker receives the variables by name only.
//
// Design: Strategy chosen at run time (local binary or container); Adapter (a product's "database dump" port is
// satisfied structurally by `PgDump`); DIP — the connection factory is injected (`PgConnect`).

import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";

import { CaughtValueSchema, caughtValueMessage } from "@kit/core/contracts";
import { z } from "zod";

import { pgConnection, type PgConnect } from "./pg-connection";

/** The server's version settings (an unreadable answer reads as unknown: the image is used). */
const ServerVersionSchema = z.object({ serverVersion: z.string(), serverVersionNum: z.string() }).catch({ serverVersion: "", serverVersionNum: "" });

/** `server_version_num` per major version (`180001` → 18). */
const SERVER_VERSION_NUM_PER_MAJOR = 10_000;

/** libpq's default port. */
const DEFAULT_PG_PORT = "5432";

/**
 * `pg_dump (PostgreSQL) 18.1` → 18; `null` when the text names no version.
 *
 * **How to use:** `majorOfPgDumpVersion(await run("pg_dump --version"))`.
 * **Where to use:** choosing between the installed binary and the image.
 * **Design:** Pure parser.
 */
export function majorOfPgDumpVersion(output: string): number | null {
	const match = /\(PostgreSQL\)\s+(?<major>\d+)/.exec(output);
	return match?.groups?.major === undefined ? null : Number(match.groups.major);
}

/**
 * `180001` → 18; `null` for anything that is not a positive integer.
 *
 * **How to use:** `majorOfServerVersionNum(row.serverVersionNum)`.
 * **Where to use:** choosing between the installed binary and the image.
 * **Design:** Pure parser.
 */
export function majorOfServerVersionNum(versionNum: string): number | null {
	const parsed = Number(versionNum);
	return Number.isInteger(parsed) && parsed > 0 ? Math.floor(parsed / SERVER_VERSION_NUM_PER_MAJOR) : null;
}

/**
 * The `PG*` variables for a connection URL (libpq reads them; nothing leaks into `ps`). `hostOverride` replaces the
 * host (a container reaching its host machine).
 *
 * **How to use:** `spawn("pg_restore", args, { env: { PATH, ...pgEnvironment(url) } })`.
 * **Where to use:** every PostgreSQL client tool started as a child process.
 * **Design:** Pure mapper (URL → environment).
 */
export function pgEnvironment(url: string, hostOverride: string | null = null): Readonly<Record<string, string>> {
	const parsed = new URL(url);
	const sslMode: string | null = parsed.searchParams.get("sslmode");
	return {
		PGHOST: hostOverride ?? parsed.hostname,
		PGPORT: parsed.port === "" ? DEFAULT_PG_PORT : parsed.port,
		PGUSER: decodeURIComponent(parsed.username),
		PGPASSWORD: decodeURIComponent(parsed.password),
		PGDATABASE: decodeURIComponent(parsed.pathname.replace(/^\//, "")),
		...(sslMode === null ? {} : { PGSSLMODE: sslMode }),
	};
}

/** Hosts a container must reach on its host machine instead. */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "::1"]);
const DOCKER_HOST_ALIAS = "host.docker.internal";
const DUMP_ARGS: readonly string[] = ["--format=custom", "--no-owner", "--no-privileges"];

type DumpProcess = ChildProcessByStdio<Writable | null, Readable, Readable>;

/**
 * Runs a command and resolves its trimmed stdout (rejects with its stderr, or its exit code when it printed none).
 *
 * **Design:** Promise adapter over a child process.
 */
function capture(command: string, args: readonly string[], env: Readonly<Record<string, string>>, searchPath: string): Promise<string> {
	return new Promise((resolve, reject): void => {
		const child = spawn(command, [...args], { env: { PATH: searchPath, ...env }, stdio: ["ignore", "pipe", "pipe"] });
		let out = "";
		let err = "";
		child.stdout.on("data", (chunk: Buffer): void => {
			out += chunk.toString();
		});
		child.stderr.on("data", (chunk: Buffer): void => {
			err += chunk.toString();
		});
		child.once("error", reject);
		child.once("close", (code: number | null): void => {
			if (code === 0) {
				resolve(out.trim());
			} else {
				reject(new Error(err.trim() || `${command} exited with ${String(code)}`));
			}
		});
	});
}

/** A running dump: its bytes, and a promise that settles when `pg_dump` exits (rejects on failure). */
export interface RunningDump {
	/** The custom-format dump, as it is produced. */
	readonly stream: Readable;
	/** Settles when `pg_dump` exits: rejects with its error output (or exit code). */
	readonly finished: Promise<void>;
}

/** Whether dumps can run here, and why not when they cannot. */
export type PgDumpAvailability = { readonly ready: true } | { readonly ready: false; readonly reason: string };

/** The versions of the dump tool that will be used and of the server (worth recording on each backup). */
export interface PgDumpVersions {
	/** `pg_dump --version` of the chosen binary (with the image when it runs through Docker). */
	readonly pgDumpVersion: string;
	/** The server's `server_version`. */
	readonly serverVersion: string;
}

/** How a {@link PgDump} is configured. */
export interface PgDumpOptions {
	/** The backup login's connection URL, or `null` when none is configured (dumps are then unavailable). */
	readonly url: string | null;
	/** Why dumps are unavailable without a URL — the product's own instruction (which variable, which command). */
	readonly unavailableReason: string;
	/** The PostgreSQL image to run when the installed `pg_dump` is older than the server (`postgres:18`). */
	readonly dockerImage: string;
	/** Where `pg_dump` and `docker` are looked up (a `PATH` value). */
	readonly searchPath: string;
	/** Opens a connection (defaults to a `pg` client). */
	readonly connect?: PgConnect;
}

/** What the version check decided. */
interface DumpPlan extends PgDumpVersions {
	/** Run the installed binary, or the image. */
	readonly kind: "local" | "docker";
}

/**
 * Takes a full custom-format dump (`pg_dump --format=custom --no-owner --no-privileges`) with its own login.
 *
 * **How to use:** `const dump = new PgDump({ url, unavailableReason, dockerImage: "postgres:18", searchPath: process.env.PATH })`;
 * check `availability()`, record `await versions()`, then `const { stream, finished } = await dump.dump()` and pipe
 * `stream` into storage while awaiting `finished`.
 * **Where to use:** a backup job (the API's backup runner, behind its `DatabaseDumpPort`).
 * **Design:** Strategy (local vs Docker binary, decided per run from both versions); DIP (connection factory injected).
 */
export class PgDump {
	private readonly _options: PgDumpOptions;

	private readonly _connect: PgConnect;

	/**
	 * Binds the options.
	 *
	 * **How to use:** construct once from the product's config.
	 * **Where to use:** the product's wiring.
	 * **Design:** Constructor injection.
	 */
	public constructor(options: PgDumpOptions) {
		this._options = options;
		this._connect = options.connect ?? pgConnection;
	}

	/**
	 * Ready with a backup login; otherwise the product's reason.
	 *
	 * **How to use:** show `reason` instead of a "back up" button when not ready.
	 * **Where to use:** status pages, before queueing a backup.
	 * **Design:** Query.
	 */
	public availability(): PgDumpAvailability {
		return this._options.url === null ? { ready: false, reason: this._options.unavailableReason } : { ready: true };
	}

	/**
	 * The versions the next dump will use (connects once to read the server's).
	 *
	 * **How to use:** `await dump.versions()` and store them with the backup.
	 * **Where to use:** at the start of a backup.
	 * **Design:** Query over the run-time plan.
	 */
	public async versions(): Promise<PgDumpVersions> {
		const plan: DumpPlan = await this.plan(this.requireUrl());
		return { pgDumpVersion: plan.pgDumpVersion, serverVersion: plan.serverVersion };
	}

	/**
	 * Starts the dump with the chosen binary.
	 *
	 * **How to use:** `const { stream, finished } = await dump.dump()`.
	 * **Where to use:** the backup job.
	 * **Design:** Command returning the running process's stream and outcome.
	 */
	public async dump(): Promise<RunningDump> {
		const url: string = this.requireUrl();
		const plan: DumpPlan = await this.plan(url);
		const child: DumpProcess =
			plan.kind === "local"
				? spawn("pg_dump", [...DUMP_ARGS], { env: { PATH: this._options.searchPath, ...pgEnvironment(url) }, stdio: ["ignore", "pipe", "pipe"] })
				: spawn("docker", [...this.dockerArgs(url), "pg_dump", ...DUMP_ARGS], {
						env: { PATH: this._options.searchPath, ...this.dockerEnv(url) },
						stdio: ["ignore", "pipe", "pipe"],
					});
		let stderr = "";
		child.stderr.on("data", (chunk: Buffer): void => {
			stderr += chunk.toString();
		});
		const finished = new Promise<void>((resolve, reject): void => {
			child.once("error", reject);
			child.once("close", (code: number | null): void => {
				if (code === 0) {
					resolve();
				} else {
					reject(new Error(stderr.trim() || `pg_dump exited with ${String(code)}`));
				}
			});
		});
		return { stream: child.stdout, finished };
	}

	/**
	 * The URL, or the product's reason as an error.
	 *
	 * **Design:** Guard clause.
	 */
	private requireUrl(): string {
		if (this._options.url === null) {
			throw new Error(this._options.unavailableReason);
		}
		return this._options.url;
	}

	/**
	 * Which `pg_dump` to run: the installed one if it is new enough, else the image.
	 *
	 * **Design:** Strategy selection.
	 */
	private async plan(url: string): Promise<DumpPlan> {
		const client = this._connect(url);
		await client.connect();
		let server: z.infer<typeof ServerVersionSchema>;
		try {
			const [row] = (await client.query(`SELECT current_setting('server_version') AS "serverVersion", current_setting('server_version_num') AS "serverVersionNum"`)).rows;
			server = ServerVersionSchema.parse(row);
		} finally {
			await client.end();
		}
		const { serverVersion } = server;
		const serverMajor: number | null = majorOfServerVersionNum(server.serverVersionNum);
		const local: string | null = await capture("pg_dump", ["--version"], {}, this._options.searchPath).catch((): null => null);
		const localMajor: number | null = local === null ? null : majorOfPgDumpVersion(local);
		if (local !== null && localMajor !== null && serverMajor !== null && localMajor >= serverMajor) {
			return { kind: "local", pgDumpVersion: local, serverVersion };
		}
		const docker: string = await this.dockerVersion(url, local, serverVersion);
		return { kind: "docker", pgDumpVersion: `${docker} (${this._options.dockerImage})`, serverVersion };
	}

	/**
	 * The image's `pg_dump --version`; a failure says which pg_dump was found and why Docker could not help.
	 *
	 * **Design:** Error enrichment.
	 */
	private async dockerVersion(url: string, local: string | null, serverVersion: string): Promise<string> {
		try {
			return await capture("docker", [...this.dockerArgs(url), "pg_dump", "--version"], this.dockerEnv(url), this._options.searchPath);
		} catch (error) {
			throw new Error(
				`The installed pg_dump (${local ?? "none"}) is older than the server (${serverVersion}), and Docker could not run ${this._options.dockerImage}: ${caughtValueMessage(CaughtValueSchema.safeParse(error).data)}`,
			);
		}
	}

	/**
	 * The `PG*` variables for the container (a loopback host becomes the host alias).
	 *
	 * **Design:** Mapper.
	 */
	private dockerEnv(url: string): Readonly<Record<string, string>> {
		const host: string = new URL(url).hostname;
		return pgEnvironment(url, LOOPBACK_HOSTS.has(host) ? DOCKER_HOST_ALIAS : null);
	}

	/**
	 * `docker run` passing the `PG*` variables by name (their values come from this process's environment).
	 *
	 * **Design:** Mapper.
	 */
	private dockerArgs(url: string): string[] {
		const names: string[] = Object.keys(this.dockerEnv(url));
		return ["run", "--rm", "-i", `--add-host=${DOCKER_HOST_ALIAS}:host-gateway`, ...names.flatMap((name: string): string[] => ["-e", name]), this._options.dockerImage];
	}
}
