// ============================================
// worker.ts — the analytics consumer's lifecycle: verify the topics, subscribe, project, and shut down gracefully
// ============================================
// Every outside thing (the Kafka clients, the database pool, the schedulers, the process) is injected, so the
// lifecycle is tested without a broker; `main.ts` wires the real ones.

import type { ConsumerLogger, HandleOutcome } from "@workspace/analytics-inbox";
import { CaughtValueSchema, caughtValueMessage } from "@workspace/shared";

import type { ConsumerEnv } from "./infrastructure/env";
import {
	assertTopicsExist,
	buildConsumeOptions,
	consumePlatformEvents,
	type KafkaConsumedRecord,
	type KafkaTopicLister,
	type PlatformEventRecord,
} from "./infrastructure/kafka";

/** The subscription's record stream; closed at shutdown. */
export interface WorkerSubscription extends AsyncIterable<KafkaConsumedRecord> {
	close(): Promise<void>;
}

/** The consumer-group client. */
export interface WorkerConsumer {
	consume(options: ReturnType<typeof buildConsumeOptions>): Promise<WorkerSubscription>;
	close(): Promise<void>;
}

/** The Kafka clients' shared parts: a new admin client, and the aggregated diagnostics to flush. */
export interface WorkerKafka {
	admin(): KafkaTopicLister & { close(): Promise<void> };
	flushLogs(): void;
}

/** A background job that starts and stops with the worker (the retention purge, the flag analytics). */
export interface WorkerJob {
	start(): void;
	stop(): Promise<void>;
}

/** What the worker needs from its process: exiting, the stop signals, and a timer. */
export interface WorkerProcess {
	exit(code: number): void;
	onceSignal(signal: NodeJS.Signals, handler: () => void): void;
	setTimer(run: () => void, delayMs: number): () => void;
}

export interface AnalyticsWorkerDependencies {
	readonly env: Pick<ConsumerEnv, "shutdownTimeoutMs" | "startFrom" | "inboxRetentionDays" | "deadLetterRetentionDays">;
	readonly topics: readonly string[];
	readonly groupId: string;
	readonly flagAnalyticsRetentionDays: number;
	readonly logger: ConsumerLogger;
	readonly kafka: WorkerKafka;
	readonly consumer: WorkerConsumer;
	readonly pool: { end(): Promise<void> };
	readonly retention: WorkerJob;
	readonly flagAnalytics: WorkerJob;
	/** Projects one record (applied, deduplicated, or durably parked). */
	readonly handle: (record: PlatformEventRecord) => Promise<HandleOutcome>;
	/** Aborts a record that is waiting between retries (released un-committed, redelivered after restart). */
	readonly abortInFlight: () => void;
	readonly process: WorkerProcess;
}

export interface AnalyticsWorker {
	/** Starts the worker; a failure to start is logged and exits with 1. */
	run(): Promise<void>;
	/** Stops in order (stream, consumer, jobs, pool) and exits: 0 when clean, 1 on failure or timeout. */
	shutdown(signal: NodeJS.Signals): Promise<void>;
}

/** Exit codes: a clean stop, and anything else. */
export const EXIT_OK = 0;
export const EXIT_FAILED = 1;

/**
 * The worker's lifecycle: verify the topics, subscribe, consume (commit after handle), start the hourly jobs; on
 * SIGINT / SIGTERM stop in order (stream, consumer, jobs, pool) under a timeout, then exit 0, or 1 on any failure.
 *
 * **How to use:** `createAnalyticsWorker(deps).run()`.
 * **Where to use:** `main.ts`; tests pass fakes for every dependency, the process included.
 * **Design:** SRP — lifecycle only (projection, inbox and jobs live elsewhere); DIP — Kafka, the pool, the jobs and
 * the process itself are injected, so start-up and shutdown are tested without a broker or a real exit.
 */
export function createAnalyticsWorker(deps: AnalyticsWorkerDependencies): AnalyticsWorker {
	const { env, logger, kafka, consumer } = deps;
	let stream: WorkerSubscription | null = null;
	let shutdownStarted = false;
	// Read through a function: `shutdown` may start while `run` awaits, which TypeScript's narrowing cannot see.
	const isShuttingDown = (): boolean => shutdownStarted;

	/** Topics are provisioned explicitly: refuse to start (with the provisioning hint) if one is missing. */
	const verifyTopics = async (): Promise<void> => {
		const admin = kafka.admin();
		try {
			await assertTopicsExist(admin, deps.topics);
		} finally {
			await admin.close();
		}
	};

	const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
		if (isShuttingDown()) {
			return;
		}
		shutdownStarted = true;
		logger.info({ event: "analytics.shutdown_started", signal, timeoutMs: env.shutdownTimeoutMs });
		const cancelForceExit = deps.process.setTimer((): void => {
			logger.error({ event: "analytics.shutdown_timed_out", timeoutMs: env.shutdownTimeoutMs });
			deps.process.exit(EXIT_FAILED);
		}, env.shutdownTimeoutMs);
		deps.abortInFlight();
		try {
			await stream?.close();
			await consumer.close();
			await deps.retention.stop();
			await deps.flagAnalytics.stop();
			await deps.pool.end();
			cancelForceExit();
			kafka.flushLogs();
			logger.info({ event: "analytics.shutdown_completed" });
			deps.process.exit(EXIT_OK);
		} catch (error) {
			cancelForceExit();
			kafka.flushLogs();
			logger.error({ event: "analytics.shutdown_failed", error: caughtValueMessage(CaughtValueSchema.safeParse(error).data) });
			deps.process.exit(EXIT_FAILED);
		}
	};

	const start = async (): Promise<void> => {
		deps.process.onceSignal("SIGINT", (): void => {
			void shutdown("SIGINT");
		});
		deps.process.onceSignal("SIGTERM", (): void => {
			void shutdown("SIGTERM");
		});
		await verifyTopics();
		const records = await consumer.consume(buildConsumeOptions(deps.topics, env.startFrom));
		stream = records;
		logger.info({ event: "analytics.subscribed", topics: deps.topics.join(","), groupId: deps.groupId, startFrom: env.startFrom });

		// At-least-once: an offset is committed only after the handler resolves (applied, deduplicated, or durably
		// parked). The handler retries transient failures itself, so it only rejects when parking is impossible or
		// shutdown interrupts it; the record is then redelivered after a restart.
		consumePlatformEvents(records, deps.handle).catch((error: unknown): void => {
			if (isShuttingDown()) {
				return;
			}
			kafka.flushLogs();
			logger.error({ event: "analytics.consume_failed", error: caughtValueMessage(CaughtValueSchema.safeParse(error).data) });
			deps.process.exit(EXIT_FAILED);
		});

		deps.retention.start();
		logger.info({ event: "analytics.retention_scheduled", inboxRetentionDays: env.inboxRetentionDays, deadLetterRetentionDays: env.deadLetterRetentionDays });
		deps.flagAnalytics.start();
		logger.info({ event: "analytics.flag_analytics_scheduled", retentionDays: deps.flagAnalyticsRetentionDays });
	};

	const run = async (): Promise<void> => {
		try {
			await start();
		} catch (error) {
			kafka.flushLogs();
			logger.error({ event: "analytics.fatal", error: caughtValueMessage(CaughtValueSchema.safeParse(error).data) });
			deps.process.exit(EXIT_FAILED);
		}
	};

	return { run, shutdown };
}
