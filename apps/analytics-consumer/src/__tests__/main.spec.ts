// main.ts's wiring: it validates the environment first, builds the real clients from it and hands them to the
// worker (whose lifecycle is worker.spec.ts's). The clients are captured here, never connected.
import { ANALYTICS_CONSUMER_ID, FLAG_ANALYTICS_RETENTION_DAYS, FlagAnalyticsScheduler, type MessageHandlerDeps, RetentionScheduler } from "@workspace/messaging/inbox";
import { KAFKA_TOPICS } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConsumerEnv } from "../infrastructure/env";
import type { PlatformEventRecord } from "../infrastructure/kafka";
import type { AnalyticsWorkerDependencies } from "../worker";

/** What the replaced modules saw. */
interface MainState {
	readonly workers: AnalyticsWorkerDependencies[];
	runs: number;
	readonly poolErrorHandlers: ((error: Error) => void)[];
	readonly poolUrls: string[];
	readonly projected: Pick<MessageHandlerDeps, "signal" | "nowMs" | "sleep">[];
}

const state = vi.hoisted((): MainState => ({ workers: [], runs: 0, poolErrorHandlers: [], poolUrls: [], projected: [] }));

vi.mock("../worker", async (importOriginal) => ({
	...(await importOriginal<typeof import("../worker")>()),
	createAnalyticsWorker: (deps: AnalyticsWorkerDependencies): { run: () => Promise<void>; shutdown: () => Promise<void> } => {
		state.workers.push(deps);
		return {
			run: (): Promise<void> => {
				state.runs += 1;
				return Promise.resolve();
			},
			shutdown: (): Promise<void> => Promise.resolve(),
		};
	},
}));

vi.mock("@workspace/messaging/inbox", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/messaging/inbox")>()),
	createConsumerPool: (url: string): { on: (event: string, handler: (error: Error) => void) => void; end: () => Promise<void> } => {
		state.poolUrls.push(url);
		return {
			on: (_event: string, handler: (error: Error) => void): void => {
				state.poolErrorHandlers.push(handler);
			},
			end: (): Promise<void> => Promise.resolve(),
		};
	},
}));

vi.mock("../infrastructure/kafka", async (importOriginal) => ({
	...(await importOriginal<typeof import("../infrastructure/kafka")>()),
	createKafkaClient: (): object => ({ admin: (): object => ({}), consumer: (groupId: string): object => ({ groupId }), flushLogs: (): void => undefined }),
}));

vi.mock("../projections/platform-events/platform-events.projection", () => ({
	projectPlatformEvent: (_record: PlatformEventRecord, deps: MessageHandlerDeps): Promise<{ kind: "duplicate"; eventId: string; attempts: number }> => {
		state.projected.push({ signal: deps.signal, nowMs: deps.nowMs, sleep: deps.sleep });
		return Promise.resolve({ kind: "duplicate", eventId: "e1", attempts: 1 });
	},
}));

const CONSUMER_URL = "postgresql://analytics_consumer_app:pw@localhost/db";

/** Exits stop the module (as `process.exit` would): the test reads the code. */
class ExitCalled extends Error {
	public constructor(public readonly code: number | string | null | undefined) {
		super(`process.exit(${String(code)})`);
	}
}

async function importMain(): Promise<void> {
	vi.resetModules();
	await import("../main");
}

beforeEach((): void => {
	state.workers.length = 0;
	state.runs = 0;
	state.poolErrorHandlers.length = 0;
	state.poolUrls.length = 0;
	state.projected.length = 0;
	vi.spyOn(process, "exit").mockImplementation((code) => {
		throw new ExitCalled(code);
	});
});

afterEach((): void => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("analytics consumer main", () => {
	it("refuses to start with an invalid environment: prints the problem and exits 1 before connecting", async () => {
		vi.stubEnv("ANALYTICS_CONSUMER_DATABASE_URL", "");
		vi.stubEnv("KAFKA_BROKERS", "");
		const stderr: string[] = [];
		vi.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array): boolean => stderr.push(String(chunk)) > 0);

		await expect(importMain()).rejects.toThrow("process.exit(1)");

		expect(stderr.join()).toContain("ANALYTICS_CONSUMER_DATABASE_URL");
		expect(state.poolUrls).toEqual([]);
		expect(state.workers).toEqual([]);
	});

	it("lets an unexpected failure while reading the environment through, without exiting quietly", async () => {
		vi.doMock("../infrastructure/env", () => ({
			loadConsumerEnv: (): ConsumerEnv => {
				throw new Error("env file unreadable");
			},
		}));
		try {
			// Not "process.exit(…)": the stubbed exit throws ExitCalled, so this error proves main never exited.
			await expect(importMain()).rejects.toThrow("env file unreadable");
			expect(state.workers).toEqual([]);
		} finally {
			vi.doUnmock("../infrastructure/env");
		}
	});

	describe("with a valid environment", () => {
		beforeEach(async (): Promise<void> => {
			vi.stubEnv("ANALYTICS_CONSUMER_DATABASE_URL", CONSUMER_URL);
			vi.stubEnv("KAFKA_BROKERS", "localhost:9092");
			await importMain();
		});

		it("runs the worker on every platform topic, in its own consumer group, on the consumer's database", () => {
			const deps = state.workers.at(0);

			expect(state.runs).toBe(1);
			expect(deps?.topics).toEqual(KAFKA_TOPICS);
			expect(deps?.groupId).toBe(ANALYTICS_CONSUMER_ID);
			expect(deps?.consumer).toEqual({ groupId: ANALYTICS_CONSUMER_ID });
			expect(state.poolUrls).toEqual([CONSUMER_URL]);
		});

		it("logs an idle connection's failure instead of crashing", () => {
			const errors: string[] = [];
			vi.spyOn(console, "error").mockImplementation((line: string): void => void errors.push(line));

			state.poolErrorHandlers.at(0)?.(new Error("terminating connection"));

			expect(errors.join()).toContain('"event":"analytics.db_pool_error"');
			expect(errors.join()).toContain("terminating connection");
		});

		it("projects records with a signal that aborting the in-flight record trips", async () => {
			const deps = state.workers.at(0);
			await deps?.handle({ topic: "platform.events", partition: 0, message: { offset: "1", value: null } });

			expect(state.projected.at(0)?.signal.aborted).toBe(false);
			deps?.abortInFlight();
			expect(state.projected.at(0)?.signal.aborted).toBe(true);
		});

		it("gives the handler the real clock and a sleep the shutdown can cut short", async () => {
			const deps = state.workers.at(0);
			await deps?.handle({ topic: "platform.events", partition: 0, message: { offset: "1", value: null } });
			const handler = state.projected.at(0);
			if (handler === undefined) {
				throw new Error("No record was projected");
			}

			expect(Math.abs(handler.nowMs() - Date.now())).toBeLessThan(1_000);
			await expect(handler.sleep(1, new AbortController().signal)).resolves.toBeUndefined();
			const stopping = new AbortController();
			stopping.abort();
			await expect(handler.sleep(60_000, stopping.signal)).rejects.toThrow();
		});

		it("gives the worker the real process: exit, the stop signals and a cancellable timer", () => {
			const deps = state.workers.at(0);
			const once = vi.spyOn(process, "once").mockImplementation((): NodeJS.Process => process);

			expect(() => deps?.process.exit(0)).toThrow("process.exit(0)");
			deps?.process.onceSignal("SIGTERM", (): void => undefined);
			expect(once.mock.calls.map((call) => call.at(0))).toEqual(["SIGTERM"]);

			vi.useFakeTimers();
			try {
				const fired = vi.fn();
				deps?.process.setTimer(fired, 1_000);
				vi.advanceTimersByTime(1_000);
				expect(fired).toHaveBeenCalledTimes(1);

				const cancelled = vi.fn();
				const cancel = deps?.process.setTimer(cancelled, 1_000);
				cancel?.();
				vi.advanceTimersByTime(5_000);
				expect(cancelled).not.toHaveBeenCalled();
			} finally {
				vi.useRealTimers();
			}
		});

		it("hands the worker the inbox retention purge and the flag analytics as its jobs", () => {
			const deps = state.workers.at(0);

			expect(deps?.retention).toBeInstanceOf(RetentionScheduler);
			expect(deps?.flagAnalytics).toBeInstanceOf(FlagAnalyticsScheduler);
			expect(deps?.flagAnalyticsRetentionDays).toBe(FLAG_ANALYTICS_RETENTION_DAYS);
		});
	});
});
