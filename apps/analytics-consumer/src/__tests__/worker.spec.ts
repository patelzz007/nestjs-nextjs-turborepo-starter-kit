import type { ConsumerLogEntry, ConsumerLogger, HandleOutcome } from "@workspace/analytics-inbox";
import { describe, expect, it } from "vitest";

import type { KafkaConsumedRecord, PlatformEventRecord } from "../infrastructure/kafka";
import { type AnalyticsWorkerDependencies, createAnalyticsWorker, EXIT_FAILED, EXIT_OK, type WorkerSubscription } from "../worker";

const TOPICS: readonly string[] = ["platform.events", "platform.audit"];
const APPLIED: HandleOutcome = { kind: "processed", eventId: "0193f2c4-0000-7000-8000-000000000001", attempts: 1 };

/** Everything the worker did, in order: a log event, a call, an exit. */
type Step = string;

/** Records the worker's logs as `level:event`. */
function recordingLogger(steps: Step[]): ConsumerLogger {
	const record =
		(level: string) =>
		(entry: ConsumerLogEntry): void => {
			steps.push(`${level}:${String(entry.event)}`);
		};
	return { info: record("info"), warn: record("warn"), error: record("error") };
}

/** A record the stream hands over; committing is recorded. */
function record(offset: number, steps: Step[]): KafkaConsumedRecord {
	return {
		topic: "platform.events",
		partition: 0,
		offset: BigInt(offset),
		value: Buffer.from("{}"),
		commit: (): void => {
			steps.push(`commit:${String(offset)}`);
		},
	};
}

/** A stream over `records`; closing it is recorded. */
function subscription(records: readonly KafkaConsumedRecord[], steps: Step[]): WorkerSubscription {
	return {
		close: (): Promise<void> => {
			steps.push("stream.close");
			return Promise.resolve();
		},
		async *[Symbol.asyncIterator](): AsyncIterator<KafkaConsumedRecord> {
			// One record per broker round trip, as the real stream hands them over.
			for (const item of records) {
				yield await Promise.resolve(item);
			}
		},
	};
}

interface Harness {
	readonly steps: Step[];
	readonly deps: AnalyticsWorkerDependencies;
	readonly signals: Map<string, () => void>;
	readonly timers: { run: () => void; cancelled: boolean }[];
	readonly handled: PlatformEventRecord[];
}

function harness(overrides: Partial<AnalyticsWorkerDependencies> & { readonly existingTopics?: readonly string[]; readonly records?: readonly number[] } = {}): Harness {
	const steps: Step[] = [];
	const signals = new Map<string, () => void>();
	const timers: { run: () => void; cancelled: boolean }[] = [];
	const handled: PlatformEventRecord[] = [];
	const records = (overrides.records ?? []).map((offset) => record(offset, steps));
	const deps: AnalyticsWorkerDependencies = {
		env: { shutdownTimeoutMs: 15_000, startFrom: "earliest", inboxRetentionDays: 14, deadLetterRetentionDays: 30 },
		topics: TOPICS,
		groupId: "analytics-consumer",
		flagAnalyticsRetentionDays: 90,
		logger: recordingLogger(steps),
		kafka: {
			admin: () => ({
				listTopics: (): Promise<string[]> => Promise.resolve([...(overrides.existingTopics ?? TOPICS)]),
				close: (): Promise<void> => {
					steps.push("admin.close");
					return Promise.resolve();
				},
			}),
			flushLogs: (): void => {
				steps.push("flushLogs");
			},
		},
		consumer: {
			consume: (options): Promise<WorkerSubscription> => {
				steps.push(`consume:${options.topics.join(",")}:${String(options.fallbackMode)}`);
				return Promise.resolve(subscription(records, steps));
			},
			close: (): Promise<void> => {
				steps.push("consumer.close");
				return Promise.resolve();
			},
		},
		pool: {
			end: (): Promise<void> => {
				steps.push("pool.end");
				return Promise.resolve();
			},
		},
		retention: { start: (): void => void steps.push("retention.start"), stop: (): Promise<void> => Promise.resolve(void steps.push("retention.stop")) },
		flagAnalytics: { start: (): void => void steps.push("flags.start"), stop: (): Promise<void> => Promise.resolve(void steps.push("flags.stop")) },
		handle: (event: PlatformEventRecord): Promise<HandleOutcome> => {
			handled.push(event);
			return Promise.resolve(APPLIED);
		},
		abortInFlight: (): void => {
			steps.push("abort");
		},
		process: {
			exit: (code: number): void => {
				steps.push(`exit:${String(code)}`);
			},
			onceSignal: (signal, handler): void => {
				signals.set(signal, handler);
			},
			setTimer: (run): (() => void) => {
				const timer = { run, cancelled: false };
				timers.push(timer);
				return (): void => {
					timer.cancelled = true;
				};
			},
		},
		...overrides,
	};
	return { steps, deps, signals, timers, handled };
}

/** Lets the consume loop (fire-and-forget) run. */
function settle(): Promise<void> {
	return new Promise((resolve) => {
		setImmediate(resolve);
	});
}

describe("the analytics worker: starting", () => {
	it("checks the topics, subscribes, then schedules its jobs", async () => {
		const { steps, deps } = harness();

		await createAnalyticsWorker(deps).run();

		expect(steps).toEqual([
			"admin.close",
			"consume:platform.events,platform.audit:earliest",
			"info:analytics.subscribed",
			"retention.start",
			"info:analytics.retention_scheduled",
			"flags.start",
			"info:analytics.flag_analytics_scheduled",
		]);
	});

	it("projects each record and commits it only after it was handled, in order", async () => {
		const { steps, deps, handled } = harness({ records: [41, 42] });

		await createAnalyticsWorker(deps).run();
		await settle();

		expect(handled.map((event) => event.message.offset)).toEqual(["41", "42"]);
		expect(steps.filter((step) => step.startsWith("commit"))).toEqual(["commit:41", "commit:42"]);
	});

	it("refuses to start when a topic is missing: logs why, exits 1, and still closes the admin client", async () => {
		const { steps, deps } = harness({ existingTopics: ["platform.events"] });

		await createAnalyticsWorker(deps).run();

		expect(steps).toEqual(["admin.close", "flushLogs", "error:analytics.fatal", "exit:1"]);
	});

	it("stops with exit 1 when projecting a record fails (it is redelivered after the restart), without committing it", async () => {
		const { steps, deps } = harness({ records: [7], handle: (): Promise<HandleOutcome> => Promise.reject(new Error("parking impossible")) });

		await createAnalyticsWorker(deps).run();
		await settle();

		expect(steps).not.toContain("commit:7");
		expect(steps.slice(-3)).toEqual(["flushLogs", "error:analytics.consume_failed", "exit:1"]);
	});
});

describe("the analytics worker: shutting down", () => {
	it("on SIGTERM: releases the waiting record, closes stream, consumer, jobs and pool in order, then exits 0", async () => {
		const { steps, deps, signals, timers } = harness();
		const worker = createAnalyticsWorker(deps);
		await worker.run();
		steps.length = 0;

		signals.get("SIGTERM")?.();
		await settle();

		expect(steps).toEqual([
			"info:analytics.shutdown_started",
			"abort",
			"stream.close",
			"consumer.close",
			"retention.stop",
			"flags.stop",
			"pool.end",
			"flushLogs",
			"info:analytics.shutdown_completed",
			`exit:${String(EXIT_OK)}`,
		]);
		expect(timers.at(0)?.cancelled).toBe(true);
	});

	it("shuts down once, whatever signals follow", async () => {
		const { steps, deps, signals } = harness();
		const worker = createAnalyticsWorker(deps);
		await worker.run();

		signals.get("SIGINT")?.();
		signals.get("SIGTERM")?.();
		await worker.shutdown("SIGTERM");
		await settle();

		expect(steps.filter((step) => step.startsWith("exit"))).toEqual([`exit:${String(EXIT_OK)}`]);
	});

	it("exits 1 when a step of the shutdown fails, and still flushes the logs", async () => {
		const { steps, deps, timers } = harness({ pool: { end: (): Promise<void> => Promise.reject(new Error("connection reset")) } });
		const worker = createAnalyticsWorker(deps);
		await worker.run();

		await worker.shutdown("SIGINT");

		expect(steps.slice(-3)).toEqual(["flushLogs", "error:analytics.shutdown_failed", `exit:${String(EXIT_FAILED)}`]);
		expect(timers.at(0)?.cancelled).toBe(true);
	});

	it("forces exit 1 when the shutdown outlives its timeout", async () => {
		const { steps, deps, timers } = harness({
			consumer: { consume: (): Promise<WorkerSubscription> => Promise.resolve(subscription([], [])), close: (): Promise<void> => new Promise(() => undefined) },
		});
		const worker = createAnalyticsWorker(deps);
		await worker.run();

		void worker.shutdown("SIGTERM");
		await settle();
		timers.at(0)?.run();

		expect(steps.slice(-2)).toEqual(["error:analytics.shutdown_timed_out", `exit:${String(EXIT_FAILED)}`]);
	});

	it("can shut down before it ever subscribed", async () => {
		const { steps, deps } = harness();

		await createAnalyticsWorker(deps).shutdown("SIGINT");

		expect(steps).not.toContain("stream.close");
		expect(steps.at(-1)).toBe(`exit:${String(EXIT_OK)}`);
	});

	it("does not report a failed projection as a crash once shutting down (the record is released, not lost)", async () => {
		let reject: (error: Error) => void = (): void => undefined;
		const { steps, deps } = harness({
			records: [9],
			handle: (): Promise<HandleOutcome> =>
				new Promise((_resolve, rejectWith) => {
					reject = rejectWith;
				}),
		});
		const worker = createAnalyticsWorker(deps);
		await worker.run();
		await settle();

		await worker.shutdown("SIGTERM");
		reject(new Error("aborted"));
		await settle();

		expect(steps).not.toContain("error:analytics.consume_failed");
		expect(steps.filter((step) => step.startsWith("exit"))).toEqual([`exit:${String(EXIT_OK)}`]);
	});
});
