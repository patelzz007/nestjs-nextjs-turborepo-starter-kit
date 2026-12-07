// The analytics consumer's entry point: the real Kafka clients, database pool and schedulers, handed to the worker
// (worker.ts owns the lifecycle and is tested there).

import { setTimeout as delay } from "node:timers/promises";

import { EnvValidationError, KAFKA_TOPICS } from "@workspace/shared";
import {
	ANALYTICS_CONSUMER_ID,
	createConsumerPool,
	FLAG_ANALYTICS_RETENTION_DAYS,
	FlagAnalyticsScheduler,
	PgInboxStore,
	RetentionScheduler,
	type AbortableSleep,
	type MessageHandlerDeps,
} from "@workspace/analytics-inbox";

import { loadConsumerEnv, type ConsumerEnv } from "./infrastructure/env";
import { createKafkaClient } from "./infrastructure/kafka";
import { createConsoleJsonLogger } from "./infrastructure/logger";
import { projectPlatformEvent } from "./projections/platform-events/platform-events.projection";
import { createAnalyticsWorker, EXIT_FAILED } from "./worker";

const SERVICE_NAME = "analytics-consumer";

/**
 * Validates the environment before connecting to anything; prints a value-free error and exits if invalid.
 *
 * **Design:** fail-fast at the composition root; any other error is rethrown (not swallowed).
 */
function loadEnvOrExit(): ConsumerEnv {
	try {
		return loadConsumerEnv();
	} catch (error) {
		if (error instanceof EnvValidationError) {
			process.stderr.write(`${error.message}\n`);
			process.exit(EXIT_FAILED);
		}
		throw error;
	}
}

const env: ConsumerEnv = loadEnvOrExit();
const logger = createConsoleJsonLogger(SERVICE_NAME);
const pool = createConsumerPool(env.databaseUrl, env.dbPool);
// An idle pooled connection can fail (server restart, network); log it instead of crashing the process.
pool.on("error", (error: Error): void => {
	logger.error({ event: "analytics.db_pool_error", error: error.message });
});
const kafkaClient = createKafkaClient(env.kafka, logger);
const inboxStore = new PgInboxStore(pool);
const shutdownSignal = new AbortController();
/**
 * A retry wait that shutdown can cut short.
 *
 * **Design:** Adapter — Node's abortable timer behind the inbox's `AbortableSleep` port.
 */
const sleep: AbortableSleep = (delayMs: number, signal: AbortSignal): Promise<void> => delay(delayMs, undefined, { signal });
/**
 * The one clock the handler and both jobs read.
 *
 * **Design:** a single injected clock (DIP), so every component agrees on "now".
 */
const nowMs = (): number => Date.now();
const handlerDeps: MessageHandlerDeps = {
	store: inboxStore,
	logger,
	consumerId: ANALYTICS_CONSUMER_ID,
	nowMs,
	retry: env.retry,
	deadLetterMaxPayloadBytes: env.deadLetterMaxPayloadBytes,
	sleep,
	random: Math.random,
	signal: shutdownSignal.signal,
};

void createAnalyticsWorker({
	env,
	topics: KAFKA_TOPICS,
	// The group id doubles as the inbox consumer id: each logical consumer dedupes on its own.
	groupId: ANALYTICS_CONSUMER_ID,
	flagAnalyticsRetentionDays: FLAG_ANALYTICS_RETENTION_DAYS,
	logger,
	kafka: kafkaClient,
	consumer: kafkaClient.consumer(ANALYTICS_CONSUMER_ID),
	pool,
	// Hourly purge of inbox claims and parked messages past their windows (advisory-locked: one instance at a time).
	retention: new RetentionScheduler({
		store: inboxStore,
		logger,
		nowMs,
		consumerId: ANALYTICS_CONSUMER_ID,
		inboxRetentionDays: env.inboxRetentionDays,
		deadLetterRetentionDays: env.deadLetterRetentionDays,
	}),
	// Hourly feature flag analytics (ADR 087): exposure and metric purges past 90 days, daily sums, experiment results.
	flagAnalytics: new FlagAnalyticsScheduler({ store: inboxStore, logger, nowMs }),
	handle: (record) => projectPlatformEvent(record, handlerDeps),
	abortInFlight: (): void => {
		shutdownSignal.abort();
	},
	process: {
		exit: (code: number): void => {
			process.exit(code);
		},
		onceSignal: (signal, handler): void => {
			process.once(signal, handler);
		},
		setTimer: (run, delayMs): (() => void) => {
			const timer = setTimeout(run, delayMs);
			return (): void => {
				clearTimeout(timer);
			};
		},
	},
}).run();
