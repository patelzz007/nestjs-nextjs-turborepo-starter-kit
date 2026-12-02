import type { SpawnSyncReturns } from "node:child_process";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, type CliRun } from "../../__tests__/cli-harness.ts";
import { settings } from "../../shared/settings.ts";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../../../..");
const API_ENV = path.join(REPO_ROOT, settings.folders.api ?? "", ".env");
const CONSUMER_ENV = path.join(REPO_ROOT, settings.folders.analyticsConsumer ?? "", ".env");
const DATABASE_URL = "postgresql://app:app@localhost:5432/app?schema=public";

/** The developer's env files, in memory (every other file is read from disk); every write is recorded instead of made. */
const disk = vi.hoisted((): { files: Map<string, string>; writes: string[] } => ({ files: new Map(), writes: [] }));
vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs")>();
	const isEnvFile = (file: string): boolean => file.endsWith(".env");
	return {
		...actual,
		existsSync: (file: string): boolean => (isEnvFile(file) ? disk.files.has(file) : actual.existsSync(file)),
		readFileSync: (file: string, encoding: "utf8"): string => (isEnvFile(file) ? (disk.files.get(file) ?? "") : actual.readFileSync(file, encoding)),
		mkdirSync: (): void => undefined,
		writeFileSync: (file: string): void => {
			disk.writes.push(file);
		},
		openSync: (): number => 99,
	};
});

interface Child {
	readonly pid: number | undefined;
	readonly exitCode: number | null;
}
/** Each step's command line, and whether it passes; each server started. */
const processes = vi.hoisted((): { lines: string[]; fails: (line: string) => boolean; cannotStart: boolean; servers: Child[]; nextServer: () => Child } => ({
	lines: [],
	fails: () => false,
	cannotStart: false,
	servers: [],
	nextServer: () => ({ pid: 4242, exitCode: null }),
}));
vi.mock("node:child_process", async () => {
	const { spawnResult: result } = await import("../../__tests__/cli-harness.ts");
	return {
		spawnSync: (_shell: string, args: readonly string[]): SpawnSyncReturns<string> => {
			const line = args.slice(2).join(" ");
			processes.lines.push(line);
			const outcome = result(processes.fails(line) ? 1 : 0);
			return processes.cannotStart ? { ...outcome, status: null, error: new Error("spawn sh ENOENT") } : outcome;
		},
		spawn: (): Child => {
			const child = processes.nextServer();
			processes.servers.push(child);
			return child;
		},
	};
});

/** Every statement sent to Postgres; `refuse` makes the connection fail. */
const database = vi.hoisted((): { statements: string[]; refuse: boolean } => ({ statements: [], refuse: false }));
vi.mock("pg", () => ({
	default: {
		Client: class {
			public connect(): Promise<void> {
				return database.refuse ? Promise.reject(new Error("connection refused")) : Promise.resolve();
			}
			public query(statement: string): Promise<void> {
				database.statements.push(statement);
				return Promise.resolve();
			}
			public end(): Promise<void> {
				return Promise.resolve();
			}
		},
	},
}));

const ports = vi.hoisted((): { occupied: boolean } => ({ occupied: false }));
vi.mock("../../shared/port-preflight.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../shared/port-preflight.ts")>()),
	findOccupiedPorts: <Server extends { id: string; port: number }>(servers: readonly Server[]): Promise<Server[]> =>
		Promise.resolve(ports.occupied ? servers.slice(0, 1) : []),
}));

const load = (): Promise<object> => import("../cli.ts");

function ci(argv: readonly string[]): Promise<CliRun> {
	return runCli(load, argv, { until: (run) => run.stdout.includes("\nTotal ") || run.stderr.includes("ci:local failed") });
}

describe("ci-local cli", () => {
	beforeEach(() => {
		disk.files = new Map([
			[API_ENV, `DATABASE_URL=${DATABASE_URL}\nREDIS_URL=redis://localhost:6379\n`],
			[CONSUMER_ENV, "ANALYTICS_CONSUMER_DATABASE_URL=postgresql://consumer:pw@localhost:5432/app\n"],
		]);
		disk.writes = [];
		processes.lines = [];
		processes.fails = (): boolean => false;
		processes.cannotStart = false;
		processes.servers = [];
		processes.nextServer = (): Child => ({ pid: 4242, exitCode: null });
		database.statements = [];
		database.refuse = false;
		ports.occupied = false;
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("runs only the chosen steps, and says it is not a full run", async () => {
		const run = await ci(["--only", "lint,test"]);

		expect(run.stdout).toContain("ci:local --only lint,test: a subset of CI, not a full run");
		expect(run.stdout).toMatch(/^PASS {2}.+ \(lint\) {2}\S/mu);
		expect(processes.lines).toHaveLength(2);
		expect(database.statements).toEqual([]);
		expect(run.exitCode).toBeUndefined();
	});

	it("falls back to the default base for a --base without a value", async () => {
		const run = await ci(["--only", "lint", "--base"]);

		expect(processes.lines).toHaveLength(1);
		expect(run.exitCode).toBeUndefined();
	});

	it("refuses an --only without step names, listing the ones it knows", async () => {
		const run = await ci(["--only"]);

		expect(processes.lines).toEqual([]);
		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^ci:local failed: --only needs step ids from: .*\(got: none\)\n$/u);
	});

	it("says when a step's command cannot be started", async () => {
		processes.cannotStart = true;

		const run = await ci(["--only", "lint"]);

		expect(run.stderr).toContain("could not start pnpm: spawn sh ENOENT");
		expect(run.exitCode).toBe(1);
	});

	it("runs the static steps and marks the database jobs skipped with --skip-e2e", async () => {
		const run = await ci(["--skip-e2e", "--base", "origin/develop", "--no-cache", "--errors-only"]);

		expect(processes.lines.some((line) => line.includes("origin/develop"))).toBe(true);
		expect(run.stdout).toContain("FAIL  Database jobs (e2e) — skipped (--skip-e2e): this is NOT a full CI run");
		expect(run.exitCode).toBe(1);
	});

	it("runs the database jobs and the browser job on throwaway databases, dropping them afterwards", async () => {
		const killed: number[] = [];
		vi.spyOn(process, "kill").mockImplementation((pid: number) => {
			killed.push(pid);
			return true;
		});

		const run = await ci(["--e2e-only"]);

		expect(run.stdout).toContain("FAIL  Static jobs (static) — skipped (--e2e-only)");
		expect(database.statements.filter((statement) => statement.startsWith("CREATE DATABASE"))).toHaveLength(4);
		expect(database.statements.filter((statement) => statement.startsWith("DROP DATABASE")).length).toBeGreaterThanOrEqual(8);
		expect(disk.writes.map((file) => path.basename(file))).toEqual(["api-ci-e2e.env", "api-ci-single.env", "api-ci-browser.env"]);
		expect(processes.servers).toHaveLength(4);
		expect(killed).toEqual([-4242, -4242, -4242, -4242]);
		expect(run.stdout).not.toContain("Analytics consumer e2e (e2e:analytics-consumer) — not run");
	});

	it("stops a database job at its first failing step, and notes a missing consumer env", async () => {
		disk.files.delete(CONSUMER_ENV);
		processes.fails = (line): boolean => line.includes("db:deploy");

		const run = await ci(["--e2e-only"]);

		expect(run.stdout).toContain("FAIL  Analytics consumer e2e (e2e:analytics-consumer) — not run: apps/analytics-consumer/.env is missing");
		expect(run.exitCode).toBe(1);
	});

	it("stops the browser job when its build fails, before any server starts", async () => {
		processes.fails = (line): boolean => line.includes("turbo run build");

		await ci(["--e2e-only"]);

		expect(processes.servers).toEqual([]);
	});

	it("stops the browser suites when the servers never come up, and points at the server logs for a failing suite", async () => {
		processes.fails = (line): boolean => line.includes("wait-for-http");
		vi.spyOn(process, "kill").mockReturnValue(true);
		const waited = await ci(["--e2e-only"]);
		expect(waited.stdout).toContain("(browser:wait)");
		expect(waited.stdout).toContain("server logs: .artifacts/ci/");

		processes.fails = (line): boolean => line.includes("@workspace/web test:browser");
		const suite = await ci(["--e2e-only"]);
		expect(suite.stdout).toMatch(/^FAIL {2}Browser e2e \(browser:web-suite\) .* — server logs: \.artifacts\/ci\/$/mu);
		expect(suite.stdout).toContain("@workspace/merchant test:browser");
	});

	it("leaves a server alone that already exited, has no process id, or whose group is gone", async () => {
		const children: Child[] = [
			{ pid: 1, exitCode: 0 },
			{ pid: undefined, exitCode: null },
			{ pid: 3, exitCode: null },
			{ pid: 3, exitCode: null },
		];
		processes.nextServer = (): Child => children.shift() ?? { pid: 3, exitCode: null };
		const kill = vi.spyOn(process, "kill").mockImplementation(() => {
			throw new Error("ESRCH");
		});

		await ci(["--e2e-only"]);

		expect(kill.mock.calls.map(([pid]) => pid)).toEqual([-3, -3]);
	});

	it("does not start the browser job while its ports are taken", async () => {
		ports.occupied = true;

		const run = await ci(["--e2e-only"]);

		expect(run.stdout).toContain("(browser:ports) — port(s) already in use:");
		expect(processes.servers).toEqual([]);
	});

	it("fails both database jobs without a DATABASE_URL in the API's env", async () => {
		disk.files.delete(API_ENV);

		const run = await ci(["--e2e-only"]);

		expect(run.stdout).toContain(`FAIL  Database + API e2e (e2e) — ${settings.folders.api ?? ""}/.env has no DATABASE_URL`);
		expect(run.stdout).toContain(`FAIL  Browser e2e (browser) — ${settings.folders.api ?? ""}/.env has no DATABASE_URL`);
	});

	it("fails with the reason when the database server cannot be reached", async () => {
		database.refuse = true;

		const run = await ci(["--e2e-only"]);

		expect(run).toMatchObject({ exitCode: 1, stderr: "ci:local failed: connection refused\n" });
	});
});
