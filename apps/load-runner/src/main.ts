// The load runner's entry point: one BullMQ worker on `operations.load-test`, one run at a time.
//   REDIS_URL=… pnpm --filter @workspace/load-runner start   (or `pnpm load-runner`: the Docker service)

import { spawn } from "node:child_process";
import { mkdtemp, open, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createBullMqConnection } from "@kit/messaging";
import { itemAt, LoadTestJobSchema, QUEUE_NAMES, type LoadTestOutcome } from "@workspace/shared";
import { Worker } from "bullmq";
import { Redis } from "ioredis";

import { loadRunnerEnv } from "./env";
import { runLoadTest, type K6Process } from "./run-load-test";

const env = loadRunnerEnv();
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
/** Bytes of each k6 output file already read. */
const offsets = new Map<string, number>();
/** A partial line at the end of the last read, completed by the next. */
const remainders = new Map<string, string>();

/**
 * The complete lines k6 appended to `path` since the last call (a trailing partial line waits for the next call);
 * none while the file does not exist yet.
 *
 * **Design:** SRP — incremental tailing only; the read position lives in this module's maps, which `forget` clears
 * when the run's files are removed.
 */
async function readNewLines(path: string): Promise<readonly string[]> {
	const handle = await open(path, "r").catch(() => null);
	if (handle === null) {
		return [];
	}
	try {
		const start: number = offsets.get(path) ?? 0;
		const { size } = await handle.stat();
		if (size <= start) {
			return [];
		}
		const buffer = Buffer.alloc(size - start);
		await handle.read(buffer, 0, buffer.length, start);
		offsets.set(path, size);
		const text = (remainders.get(path) ?? "") + buffer.toString("utf8");
		// The text after the last newline is a line k6 has not finished writing; the next read completes it.
		const lines = text.split("\n");
		remainders.set(path, itemAt(lines, -1, ""));
		return lines.slice(0, -1);
	} finally {
		await handle.close();
	}
}

/**
 * Drops the read position of `path` (its run is over and its directory removed), so a long-lived runner does not
 * keep one entry per finished run.
 *
 * **Design:** SRP — the counterpart of `readNewLines`' bookkeeping.
 */
function forget(path: string): void {
	offsets.delete(path);
	remainders.delete(path);
}

/**
 * Starts k6 on the run's script and plan, writing its measurements to `outputPath`.
 *
 * **Design:** Adapter — a child process behind the `K6Process` port `runLoadTest` depends on (DIP); a spawn failure
 * settles `exited` with 1 instead of throwing, so the run reports an error outcome.
 */
function startK6(paths: { readonly scriptPath: string; readonly configPath: string; readonly outputPath: string }): K6Process {
	const child = spawn(
		env.K6_BINARY,
		["run", "--quiet", "--no-summary", "--no-usage-report", "--out", `json=${paths.outputPath}`, "-e", `LOAD_TEST_CONFIG=${paths.configPath}`, paths.scriptPath],
		{
			stdio: env.K6_VERBOSE ? "inherit" : "ignore",
		},
	);
	return {
		exited: new Promise((resolve) => {
			child.once("error", (error: Error) => {
				console.error(`k6 could not start: ${error.message}`);
				resolve(1);
			});
			child.once("close", (code: number | null) => {
				resolve(code ?? 1);
			});
		}),
		stop: (): void => {
			child.kill("SIGINT");
		},
	};
}

const worker = new Worker(
	QUEUE_NAMES.operationsLoadTest,
	async (job): Promise<LoadTestOutcome> => {
		console.log(`Load test ${String(job.id)} started`);
		const outcome = await runLoadTest(LoadTestJobSchema.parse(job.data), {
			targetOverride: env.LOAD_TEST_TARGET_URL,
			prepare: async (script, config) => {
				const directory = await mkdtemp(join(tmpdir(), "load-test-"));
				const scriptPath = join(directory, "script.js");
				const configPath = join(directory, "config.json");
				await writeFile(scriptPath, script);
				await writeFile(configPath, config);
				const outputPath = join(directory, "results.jsonl");
				return {
					scriptPath,
					configPath,
					outputPath,
					cleanup: async (): Promise<void> => {
						forget(outputPath);
						await rm(directory, { recursive: true, force: true });
					},
				};
			},
			startK6,
			readNewLines,
			isStopRequested: async (abortKey) => (await redis.exists(abortKey)) === 1,
			reportProgress: (progress) => job.updateProgress(progress),
			now: Date.now,
			sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
		});
		console.log(`Load test ${String(job.id)} ended: ${outcome.status}, ${String(outcome.totals.requests)} requests`);
		return outcome;
	},
	{ connection: createBullMqConnection(env.REDIS_URL), prefix: env.BULLMQ_PREFIX, concurrency: 1 },
);

/**
 * Stops taking jobs (the run in flight finishes first), then closes Redis.
 *
 * **Design:** SRP — graceful shutdown on SIGINT / SIGTERM, wired once below.
 */
async function shutdown(): Promise<void> {
	await worker.close();
	redis.disconnect();
	console.log("Load runner stopped.");
}

process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
console.log(`Load runner waiting for load tests on ${QUEUE_NAMES.operationsLoadTest}`);
