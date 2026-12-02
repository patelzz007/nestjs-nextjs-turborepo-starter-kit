import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEV_SERVERS, PAGE_TARGETS, PHASES } from "../dev-timing-plan.ts";
import type { Measurement } from "../timing.ts";

/** `pnpm dev`, as a process group the test controls. */
class FakeStack extends EventEmitter {
	public readonly pid: number | undefined;
	public exitCode: number | null = null;
	public readonly stdout = new PassThrough();
	public readonly stderr = new PassThrough();

	public constructor(pid: number | undefined) {
		super();
		this.pid = pid;
	}
}

interface Scenario {
	/** Answers of the port check, in order; the last one repeats. */
	occupied: number[][];
	pid: number | undefined;
	/** The signal the stack exits on (none: it never exits), or whether signalling it fails. */
	exitsOn: string | null;
	killFails: boolean;
	readiness: () => Promise<{ measurements: Measurement[]; readyAt: Map<string, number> }>;
	bootFails: boolean;
	signIn: (readers: {
		readLoginCode: (email: string, previous: string | undefined) => Promise<string>;
		readCurrentCode: (email: string) => Promise<string | undefined>;
	}) => Promise<string>;
	bundleFails: boolean;
	/** Mailpit's answers to `pnpm mail:latest`, in order; the last one repeats. A null answer fails the command. */
	mail: (string | null)[];
	cacheEntries: string[] | null;
	stacks: FakeStack[];
	signals: string[];
	removed: string[];
	signedInAs: string[];
}
const scenario = vi.hoisted((): Scenario => ({
	occupied: [[]],
	pid: 777,
	exitsOn: "SIGINT",
	killFails: false,
	readiness: () => Promise.resolve({ measurements: [], readyAt: new Map() }),
	bootFails: false,
	signIn: () => Promise.resolve("session=1"),
	bundleFails: false,
	mail: ["123456"],
	cacheEntries: [],
	stacks: [],
	signals: [],
	removed: [],
	signedInAs: [],
}));

function nextOf<T>(answers: T[]): T | undefined {
	return answers.length > 1 ? answers.shift() : answers.at(0);
}

vi.mock("node:child_process", async () => {
	const { promisify } = await import("node:util");
	const exec = Object.assign((): void => undefined, {
		[promisify.custom]: (): Promise<{ stdout: string }> => {
			const answer = nextOf(scenario.mail);
			return answer === null || answer === undefined ? Promise.reject(new Error("mail:latest failed")) : Promise.resolve({ stdout: `${answer}\n` });
		},
	});
	return {
		exec,
		spawn: (): FakeStack => {
			const stack = new FakeStack(scenario.pid);
			scenario.stacks.push(stack);
			return stack;
		},
	};
});
vi.mock("node:fs/promises", () => ({
	rm: (target: string): Promise<void> => {
		scenario.removed.push(target);
		return Promise.resolve();
	},
	readdir: (): Promise<string[]> => (scenario.cacheEntries === null ? Promise.reject(new Error("ENOENT")) : Promise.resolve(scenario.cacheEntries)),
}));
vi.mock("node:timers/promises", () => ({ setTimeout: (): Promise<void> => Promise.resolve() }));
vi.mock("../../shared/port-preflight.ts", () => ({
	findOccupiedPorts: (): Promise<{ id: string; port: number }[]> => Promise.resolve((nextOf(scenario.occupied) ?? []).map((port) => ({ id: `server-${String(port)}`, port }))),
}));
vi.mock("../measure.ts", () => ({
	measureReadiness: (): ReturnType<Scenario["readiness"]> => scenario.readiness(),
	apiBootMeasurement: (): Measurement => {
		if (scenario.bootFails) {
			throw new Error("the API never answered /health/ready");
		}
		return { phase: "B", target: "api", ms: 900 };
	},
	measureDownload: ({ phase, target }: { phase: string; target: string }): Promise<Measurement> => Promise.resolve({ phase, target, ms: 50 }),
}));
vi.mock("../probes.ts", () => ({
	readLaunchAssetUrl: (): Promise<string> => (scenario.bundleFails ? Promise.reject(new Error("metro is down")) : Promise.resolve("http://localhost:8081/bundle")),
}));
vi.mock("../session.ts", () => ({
	signIn: (options: Parameters<Scenario["signIn"]>[0] & { account: { email: string } }): Promise<string> => {
		scenario.signedInAs.push(options.account.email);
		return scenario.signIn(options);
	},
}));

const { resetToCold, runDevTiming } = await import("../run-dev-timing.ts");

describe("runDevTiming", () => {
	let repoRoot: string;

	beforeEach(() => {
		repoRoot = mkdtempSync(path.join(tmpdir(), "run-dev-timing-"));
		Object.assign(scenario, {
			occupied: [[]],
			pid: 777,
			exitsOn: "SIGINT",
			killFails: false,
			readiness: (): ReturnType<Scenario["readiness"]> => Promise.resolve({ measurements: [{ phase: "A", target: "web", ms: 1000 }], readyAt: new Map([["api", 2000]]) }),
			bootFails: false,
			signIn: (): Promise<string> => Promise.resolve("session=1"),
			bundleFails: false,
			mail: ["123456"],
			cacheEntries: [],
			stacks: [],
			signals: [],
			removed: [],
			signedInAs: [],
		});
		vi.spyOn(process, "kill").mockImplementation((pid: number, signal?: string | number): true => {
			if (scenario.killFails) {
				throw new Error("ESRCH");
			}
			scenario.signals.push(`${String(pid)} ${String(signal)}`);
			const [stack] = scenario.stacks;
			if (signal === scenario.exitsOn) {
				stack?.emit("exit", 0);
			}
			return true;
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	function run(mode: "cold" | "warm" = "warm", signal: AbortSignal = new AbortController().signal, sessions?: Map<string, string>): ReturnType<typeof runDevTiming> {
		return runDevTiming({ repoRoot, mode, logPath: path.join(repoRoot, "dev.log"), signal, ...(sessions === undefined ? {} : { sessions }) });
	}

	it("measures every phase, signs in once per account, and stops the stack with SIGINT", async () => {
		const sessions = new Map<string, string>();

		const result = await run("warm", new AbortController().signal, sessions);

		expect(result.errors).toEqual([]);
		expect(result.measurements.map((measurement) => measurement.phase)).toEqual(["A", "B", ...PAGE_TARGETS.map(() => PHASES.firstPageCompile.id), PHASES.firstMetroBundle.id]);
		const accounts = new Set(PAGE_TARGETS.map((page) => `${page.account.clientType} ${page.account.email}`));
		expect(scenario.signedInAs).toHaveLength(accounts.size);
		expect([...sessions.keys()]).toEqual([...accounts]);
		expect(scenario.signals).toEqual(["-777 SIGINT"]);
	});

	it("reuses a session from an earlier run instead of signing in again", async () => {
		const sessions = new Map(PAGE_TARGETS.map((page) => [`${page.account.clientType} ${page.account.email}`, "session=old"]));

		await run("warm", new AbortController().signal, sessions);

		expect(scenario.signedInAs).toEqual([]);
	});

	it("records each phase's failure and carries on", async () => {
		scenario.bootFails = true;
		scenario.signIn = (): Promise<string> => Promise.reject(new Error("login refused"));
		scenario.bundleFails = true;

		const result = await run();

		expect(result.errors).toEqual([
			`phase ${PHASES.apiBoot.id}: the API never answered /health/ready`,
			...PAGE_TARGETS.map((page) => `phase ${PHASES.firstPageCompile.id} (${page.id}): login refused`),
			`phase ${PHASES.firstMetroBundle.id}: metro is down`,
		]);
	});

	it("records a failed readiness phase as the cold-dev phase", async () => {
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => Promise.reject(new Error("servers never came up"));

		const result = await run();

		expect(result.errors).toEqual([`phase ${PHASES.coldDev.id}: servers never came up`]);
	});

	it("stops the stack when interrupted, and says the run was interrupted", async () => {
		const interrupted = new AbortController();
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => {
			interrupted.abort(new Error("interrupted by SIGINT"));
			return Promise.reject(new Error("aborted"));
		};

		const result = await run("warm", interrupted.signal);

		expect(result.errors).toEqual(["run interrupted: interrupted by SIGINT"]);
		expect(scenario.signals.at(0)).toBe("-777 SIGINT");
	});

	it("names a non-Error interruption as it was given", async () => {
		const interrupted = new AbortController();
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => {
			interrupted.abort("Ctrl-C");
			return Promise.reject(new Error("aborted"));
		};

		const result = await run("warm", interrupted.signal);

		expect(result.errors).toEqual(["run interrupted: Ctrl-C"]);
	});

	it("refuses to start an interrupted run, or while a dev port is taken", async () => {
		const interrupted = new AbortController();
		interrupted.abort(new Error("stop"));
		await expect(run("warm", interrupted.signal)).rejects.toThrow("stop");

		scenario.occupied = [[DEV_SERVERS.at(0)?.port ?? 0]];
		await expect(run()).rejects.toThrow(/^port\(s\) already in use: \d+ \(server-\d+\) — stop the running dev servers first$/u);
		expect(scenario.stacks).toEqual([]);
	});

	it("escalates to SIGTERM and SIGKILL while the stack outlives each grace period", async () => {
		scenario.exitsOn = null;

		await run();

		expect(scenario.signals).toEqual(["-777 SIGINT", "-777 SIGTERM", "-777 SIGKILL"]);
	});

	it("stops escalating once the stack has exited on SIGTERM", async () => {
		scenario.exitsOn = "SIGTERM";

		await run();

		expect(scenario.signals).toEqual(["-777 SIGINT", "-777 SIGTERM"]);
	});

	it("leaves a stack alone whose group is already gone, that has no pid, or that already exited", async () => {
		scenario.killFails = true;
		await expect(run()).resolves.toMatchObject({ errors: [] });

		scenario.killFails = false;
		scenario.pid = undefined;
		await run();
		expect(scenario.signals).toEqual([]);

		scenario.pid = 777;
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => {
			const [stack] = scenario.stacks.slice(-1);
			if (stack !== undefined) {
				stack.exitCode = 1;
			}
			return Promise.resolve({ measurements: [], readyAt: new Map() });
		};
		await run();
		expect(scenario.signals).toEqual([]);
	});

	it("waits for the ports to close after the stack stops, and fails when they never do", async () => {
		scenario.occupied = [[], [8080], []];
		await expect(run()).resolves.toMatchObject({ mode: "warm" });

		scenario.occupied = [[], [8080]];
		const clock = { now: 0 };
		vi.spyOn(Date, "now").mockImplementation(() => {
			clock.now += 20_000;
			return clock.now;
		});
		await expect(run()).rejects.toThrow("ports still in use after stopping pnpm dev: 8080");
	});

	it("aborts the readiness wait the moment the stack exits on its own", async () => {
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => {
			const [stack] = scenario.stacks.slice(-1);
			stack?.emit("exit", 1);
			return Promise.reject(new Error("pnpm dev exited"));
		};

		const result = await run();

		expect(result.errors).toEqual([`phase ${PHASES.coldDev.id}: pnpm dev exited`]);
	});

	it("records what the dev stack prints", async () => {
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => {
			const [stack] = scenario.stacks.slice(-1);
			stack?.stdout.write("api:dev: compiled successfully\n");
			stack?.stderr.write("web:dev: warning\n");
			return new Promise((resolve) => {
				setImmediate(() => {
					resolve({ measurements: [], readyAt: new Map() });
				});
			});
		};

		await run();

		const { existsSync, readFileSync } = await import("node:fs");
		const logFile = path.join(repoRoot, "dev.log");
		await vi.waitFor(() => {
			expect(existsSync(logFile) && readFileSync(logFile, "utf8")).toContain("api:dev: compiled successfully\n");
		});
	});
});

describe("the login code reader handed to signIn", () => {
	let repoRoot: string;
	let readers: Parameters<Scenario["signIn"]>[0] | undefined;

	beforeEach(() => {
		repoRoot = mkdtempSync(path.join(tmpdir(), "run-dev-timing-"));
		Object.assign(scenario, { occupied: [[]], exitsOn: "SIGINT", killFails: false, pid: 777, stacks: [], signals: [], signedInAs: [] });
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => Promise.resolve({ measurements: [], readyAt: new Map() });
		scenario.signIn = (options): Promise<string> => {
			readers = options;
			return Promise.resolve("session=1");
		};
		vi.spyOn(process, "kill").mockReturnValue(true);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	async function readersOf(): Promise<Parameters<Scenario["signIn"]>[0]> {
		await runDevTiming({ repoRoot, mode: "warm", logPath: path.join(repoRoot, "dev.log"), signal: new AbortController().signal });
		if (readers === undefined) {
			throw new Error("signIn was never called");
		}
		return readers;
	}

	it("reads the newest code from Mailpit, waiting past the one already used", async () => {
		const { readLoginCode, readCurrentCode } = await readersOf();

		scenario.mail = ["111111", "111111", "", "222222"];
		await expect(readLoginCode("admin@example.com", "111111")).resolves.toBe("222222");

		scenario.mail = ["333333"];
		await expect(readCurrentCode("admin@example.com")).resolves.toBe("333333");
		scenario.mail = [null];
		await expect(readCurrentCode("admin@example.com")).resolves.toBeUndefined();
	});

	it("gives up after the code timeout, and refuses an address the shell could misread", async () => {
		const { readLoginCode, readCurrentCode } = await readersOf();
		scenario.mail = [""];
		const clock = { now: 0 };
		vi.spyOn(Date, "now").mockImplementation(() => {
			clock.now += 30_000;
			return clock.now;
		});

		await expect(readLoginCode("admin@example.com", undefined)).rejects.toThrow("no new login code for admin@example.com reached Mailpit");
		await expect(readCurrentCode("a@b.c; rm -rf ~")).rejects.toThrow("refusing to pass a malformed mailbox address to the shell");
	});
});

describe("resetToCold", () => {
	beforeEach(() => {
		scenario.removed = [];
	});

	it("deletes the build caches and Metro's caches, and skips a cache folder that does not exist", async () => {
		scenario.cacheEntries = ["metro-cache", "metro-file-map-abc", "unrelated"];
		await resetToCold("/repo");
		expect(scenario.removed).toContain("/repo/.turbo");
		expect(scenario.removed.filter((target) => target.endsWith("metro-cache"))).not.toEqual([]);
		expect(scenario.removed.some((target) => target.endsWith("unrelated"))).toBe(false);

		scenario.removed = [];
		scenario.cacheEntries = null;
		await resetToCold("/repo");
		expect(scenario.removed.every((target) => target.startsWith("/repo/"))).toBe(true);
	});

	it("resets a cold run before starting the stack", async () => {
		const repoRoot = mkdtempSync(path.join(tmpdir(), "run-dev-timing-"));
		scenario.cacheEntries = [];
		Object.assign(scenario, { occupied: [[]], stacks: [], pid: 777, exitsOn: "SIGINT", killFails: false });
		scenario.readiness = (): ReturnType<Scenario["readiness"]> => Promise.resolve({ measurements: [], readyAt: new Map() });
		vi.spyOn(process, "kill").mockReturnValue(true);

		await runDevTiming({ repoRoot, mode: "cold", logPath: path.join(repoRoot, "dev.log"), signal: new AbortController().signal });

		expect(scenario.removed).toContain(path.join(repoRoot, ".turbo"));
		vi.restoreAllMocks();
	});
});
