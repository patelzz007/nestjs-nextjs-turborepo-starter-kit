// main.ts's wiring: one BullMQ worker on the load-test queue, one run at a time, handing runLoadTest (tested in
// run-load-test.spec.ts) the real ports: temp files for the script and plan, a k6 child process, an incremental reader
// of k6's output, the abort key in Redis and the job's progress. It stops the worker and Redis on SIGINT / SIGTERM.
// The clients and k6 are replaced here; the temp files and the output reader use the real file system.
import { EventEmitter } from "node:events";
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { QUEUE_NAMES, type LoadTestJob, type LoadTestOutcome, type LoadTestProgress } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RunDeps } from "../run-load-test";
import { loadTestJob } from "./fixtures";

/** The k6 child the fake spawn hands back: it records the signals sent to it. */
class FakeChild extends EventEmitter {
	public readonly signals: string[] = [];

	public kill(signal: string): boolean {
		this.signals.push(signal);
		return true;
	}
}

interface FakeJob {
	readonly id: string;
	readonly data: LoadTestJob;
	updateProgress(progress: LoadTestProgress): Promise<void>;
}

interface WorkerSeen {
	readonly name: string;
	readonly processor: (job: FakeJob) => Promise<LoadTestOutcome>;
	readonly options: { readonly connection: { readonly url: string }; readonly prefix: string; readonly concurrency: number };
}

interface MainState {
	workers: WorkerSeen[];
	closedWorkers: number;
	redisUrls: string[];
	disconnects: number;
	existsReply: number;
	spawned: { readonly command: string; readonly args: readonly string[]; readonly stdio: string; readonly child: FakeChild }[];
	deps: RunDeps[];
}

const state = vi.hoisted((): MainState => ({ workers: [], closedWorkers: 0, redisUrls: [], disconnects: 0, existsReply: 0, spawned: [], deps: [] }));

const OUTCOME: LoadTestOutcome = {
	status: "COMPLETED",
	abortReason: null,
	error: null,
	points: [],
	steps: [],
	totals: { requests: 12, failures: 0, p50Ms: null, p95Ms: null, p99Ms: null, peakRps: null },
};

vi.mock("bullmq", () => ({
	Worker: class {
		public constructor(name: string, processor: WorkerSeen["processor"], options: WorkerSeen["options"]) {
			state.workers.push({ name, processor, options });
		}

		public close(): Promise<void> {
			state.closedWorkers += 1;
			return Promise.resolve();
		}
	},
}));

vi.mock("ioredis", () => ({
	Redis: class {
		public constructor(url: string) {
			state.redisUrls.push(url);
		}

		public exists(): Promise<number> {
			return Promise.resolve(state.existsReply);
		}

		public disconnect(): void {
			state.disconnects += 1;
		}
	},
}));

vi.mock("@kit/messaging", () => ({ createBullMqConnection: (url: string): { readonly url: string } => ({ url }) }));

vi.mock("node:child_process", () => ({
	spawn: (command: string, args: readonly string[], options: { readonly stdio: string }): FakeChild => {
		const child = new FakeChild();
		state.spawned.push({ command, args, stdio: options.stdio, child });
		return child;
	},
}));

vi.mock("../run-load-test", () => ({
	runLoadTest: (_job: LoadTestJob, deps: RunDeps): Promise<LoadTestOutcome> => {
		state.deps.push(deps);
		return Promise.resolve(OUTCOME);
	},
}));

const REDIS_URL = "redis://redis.test:6379";
/** The interrupt / terminate handlers main.ts registers, captured instead of bound to this test process. */
const signalHandlers = new Map<string, () => void>();

async function importMain(env: Readonly<Record<string, string>> = {}): Promise<void> {
	vi.stubEnv("REDIS_URL", REDIS_URL);
	for (const [key, value] of Object.entries(env)) {
		vi.stubEnv(key, value);
	}
	vi.resetModules();
	await import("../main");
}

function onlyWorker(): WorkerSeen {
	const [worker] = state.workers;
	if (worker === undefined) {
		throw new Error("main.ts started no worker");
	}
	return worker;
}

/** Runs one job through the worker and returns the ports it handed runLoadTest. */
async function runJob(updateProgress: FakeJob["updateProgress"] = (): Promise<void> => Promise.resolve()): Promise<RunDeps> {
	await onlyWorker().processor({ id: "7", data: loadTestJob(), updateProgress });
	const [deps] = state.deps;
	if (deps === undefined) {
		throw new Error("the worker did not run the load test");
	}
	return deps;
}

function onlySpawn(): MainState["spawned"][number] {
	const [spawned] = state.spawned;
	if (spawned === undefined) {
		throw new Error("k6 was not started");
	}
	return spawned;
}

const PATHS = { scriptPath: "/tmp/s.js", configPath: "/tmp/c.json", outputPath: "/tmp/r.jsonl" };

beforeEach((): void => {
	state.workers = [];
	state.closedWorkers = 0;
	state.redisUrls = [];
	state.disconnects = 0;
	state.existsReply = 0;
	state.spawned = [];
	state.deps = [];
	signalHandlers.clear();
	vi.spyOn(process, "once").mockImplementation((event: string | symbol, listener: () => void): NodeJS.Process => {
		signalHandlers.set(String(event), listener);
		return process;
	});
	vi.spyOn(console, "log").mockImplementation((): void => undefined);
	vi.spyOn(console, "error").mockImplementation((): void => undefined);
});

afterEach((): void => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

describe("the load runner's entry point", () => {
	it("starts one worker on the load-test queue, one run at a time, with the API's Redis and prefix", async () => {
		await importMain({ BULLMQ_PREFIX: "ops" });

		const worker = onlyWorker();
		expect(worker.name).toBe(QUEUE_NAMES.operationsLoadTest);
		expect(worker.options).toEqual({ connection: { url: REDIS_URL }, prefix: "ops", concurrency: 1 });
		expect(state.redisUrls).toEqual([REDIS_URL]);
	});

	it("runs a job and returns its outcome, passing the target override through", async () => {
		await importMain({ LOAD_TEST_TARGET_URL: "http://host.docker.internal:8080" });

		const outcome = await onlyWorker().processor({ id: "7", data: loadTestJob(), updateProgress: (): Promise<void> => Promise.resolve() });

		expect(outcome).toEqual(OUTCOME);
		expect(state.deps.at(-1)?.targetOverride).toBe("http://host.docker.internal:8080");
	});

	it("writes the script and plan to a temp folder that its cleanup removes", async () => {
		await importMain();
		const deps = await runJob();

		const files = await deps.prepare("export default () => {}", '{"vus":1}');

		expect(await readFile(files.scriptPath, "utf8")).toBe("export default () => {}");
		expect(await readFile(files.configPath, "utf8")).toBe('{"vus":1}');
		expect(files.outputPath.endsWith("results.jsonl")).toBe(true);
		await files.cleanup();
		await expect(stat(files.scriptPath)).rejects.toThrow();
	});

	it("forgets a finished run's read position, so a new file at the same path is read from its start", async () => {
		await importMain();
		const deps = await runJob();
		const files = await deps.prepare("", "{}");
		await writeFile(files.outputPath, "first\n");
		expect(await deps.readNewLines(files.outputPath)).toEqual(["first"]);

		await files.cleanup();
		await mkdir(dirname(files.outputPath), { recursive: true });
		try {
			await writeFile(files.outputPath, "next\n");
			// Without forgetting, the old offset (6 bytes) would skip this whole file.
			expect(await deps.readNewLines(files.outputPath)).toEqual(["next"]);
		} finally {
			await rm(dirname(files.outputPath), { recursive: true, force: true });
		}
	});

	it("starts k6 quietly with its JSON output and plan, and stops it with an interrupt", async () => {
		await importMain();
		const deps = await runJob();

		const k6 = deps.startK6(PATHS);
		const spawned = onlySpawn();
		k6.stop();
		spawned.child.emit("close", 0);

		expect(spawned.command).toBe("k6");
		expect(spawned.args).toEqual(["run", "--quiet", "--no-summary", "--no-usage-report", "--out", "json=/tmp/r.jsonl", "-e", "LOAD_TEST_CONFIG=/tmp/c.json", "/tmp/s.js"]);
		expect(spawned.stdio).toBe("ignore");
		expect(spawned.child.signals).toEqual(["SIGINT"]);
		await expect(k6.exited).resolves.toBe(0);
	});

	it("shows k6's own output when verbose, and counts a signal exit or a failed start as a failure", async () => {
		await importMain({ K6_VERBOSE: "true" });
		const deps = await runJob();

		const killed = deps.startK6(PATHS);
		const [first] = state.spawned;
		first?.child.emit("close", null);
		const missing = deps.startK6(PATHS);
		state.spawned.at(-1)?.child.emit("error", new Error("spawn k6 ENOENT"));

		expect(first?.stdio).toBe("inherit");
		await expect(killed.exited).resolves.toBe(1);
		await expect(missing.exited).resolves.toBe(1);
		expect(console.error).toHaveBeenCalledWith("k6 could not start: spawn k6 ENOENT");
	});

	it("reads k6's output a complete line at a time, carrying a partial line to the next read", async () => {
		await importMain();
		const deps = await runJob();
		const directory = await mkdtemp(join(tmpdir(), "load-runner-spec-"));
		const output = join(directory, "results.jsonl");

		try {
			expect(await deps.readNewLines(output)).toEqual([]);
			await writeFile(output, "first\nsec");
			expect(await deps.readNewLines(output)).toEqual(["first"]);
			expect(await deps.readNewLines(output)).toEqual([]);
			await appendFile(output, "ond\n");
			expect(await deps.readNewLines(output)).toEqual(["second"]);
		} finally {
			await rm(directory, { recursive: true, force: true });
		}
	});

	it("reads a stop request from Redis, reports progress on the job, and keeps time", async () => {
		await importMain();
		const updateProgress = vi.fn<(progress: LoadTestProgress) => Promise<void>>().mockResolvedValue(undefined);
		const deps = await runJob(updateProgress);

		expect(await deps.isStopRequested("abort:7")).toBe(false);
		state.existsReply = 1;
		expect(await deps.isStopRequested("abort:7")).toBe(true);
		await deps.reportProgress({ points: [], steps: [] });
		expect(updateProgress).toHaveBeenCalledWith({ points: [], steps: [] });
		expect(deps.now()).toBeGreaterThan(0);
		await expect(deps.sleep(1)).resolves.toBeUndefined();
	});

	it("closes the worker and Redis on an interrupt or a terminate", async () => {
		await importMain();

		signalHandlers.get("SIGINT")?.();
		signalHandlers.get("SIGTERM")?.();
		await vi.waitFor((): void => {
			expect(state.closedWorkers).toBe(2);
		});

		expect(state.disconnects).toBe(2);
		expect(console.log).toHaveBeenCalledWith("Load runner stopped.");
	});
});
