import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import { Admin, ProduceAcks, Producer, compatibilityPartitioner, stringSerializers } from "@platformatic/kafka";
import { CaughtValueSchema, caughtValueError, caughtValueMessage } from "@kit/core/contracts";

import type { MessagingHealthIndicator } from "../../core/health";
import {
	DEFAULT_KAFKA_REQUEST_TIMEOUT_MS,
	buildKafkaClientOptions,
	kafkaLogSinkFrom,
	observeKafkaClient,
	type KafkaClientLogEntry,
	type KafkaLogSink,
} from "../../kafka/kafka-client-config";
import { kafkaConnectRetryDelayMs } from "../../kafka/kafka-connect-backoff";
import { withKafkaDeadline } from "../../kafka/kafka-deadline";
import { AggregatingKafkaLogSink } from "../../kafka/kafka-log-aggregator";
import { MessageEnvelopeSchema, type MessageEnvelope } from "../../schemas/outbox";

import { type ResolvedMessagingOptions } from "../messaging-options";
import { MESSAGING_OPTIONS } from "../tokens";

/** Kafka header carrying the stable event id — lets consumers dedupe without parsing the body. */
export const KAFKA_EVENT_ID_HEADER = "event-id";

/** Kafka header carrying the event type (routing / filtering without parsing the body). */
export const KAFKA_EVENT_TYPE_HEADER = "event-type";

/** Budget (ms) for the health probe's metadata request. */
export const KAFKA_HEALTH_PROBE_TIMEOUT_MS = 5_000;

/** Backend name reported by the health indicator. */
export const KAFKA_CLIENT_BACKEND = "platformatic-kafka";

/** The client names the producer's diagnostics carry. */
const PRODUCER_NAMESPACE = "producer";
const ADMIN_NAMESPACE = "admin";

/**
 * Producer lifecycle. Only `connected` can publish:
 * `disabled` (no brokers configured) and every other state fail fast.
 */
export type KafkaProducerState = "disabled" | "idle" | "connecting" | "connected" | "disconnecting" | "disconnected";

/**
 * `publish()` on a producer whose brokers are not configured — there is nothing that could deliver the event.
 *
 * **How to use:** catch it in the outbox relay to keep the row for later.
 * **Where to use:** thrown by {@link KafkaProducerService.publish}.
 * **Design:** a typed error carrying the topic (Liskov: narrowable with `instanceof`).
 */
export class KafkaProducerDisabledError extends Error {
	public readonly topic: string;

	/**
	 * Names the topic that could not be published to.
	 *
	 * **How to use:** thrown by the producer; never constructed by callers.
	 * **Where to use:** `publish` only.
	 * **Design:** typed error constructor.
	 */
	public constructor(topic: string) {
		super(`Kafka is not configured (no brokers) — cannot publish to ${topic}`);
		this.name = "KafkaProducerDisabledError";
		this.topic = topic;
	}
}

/**
 * `publish()` while the producer is not connected (before init, during or after shutdown).
 *
 * **How to use:** catch it in the outbox relay to retry later.
 * **Where to use:** thrown by {@link KafkaProducerService.publish}.
 * **Design:** a typed error carrying the topic and the producer state.
 */
export class KafkaProducerNotConnectedError extends Error {
	public readonly topic: string;
	public readonly state: KafkaProducerState;

	/**
	 * Names the topic and the state the producer was in.
	 *
	 * **How to use:** thrown by the producer; never constructed by callers.
	 * **Where to use:** `publish` only.
	 * **Design:** typed error constructor.
	 */
	public constructor(topic: string, state: KafkaProducerState) {
		super(`Kafka producer is ${state}, not connected — cannot publish to ${topic}`);
		this.name = "KafkaProducerNotConnectedError";
		this.topic = topic;
		this.state = state;
	}
}

/**
 * The broker did not acknowledge the message (deadline, missing topic, authorization, …).
 *
 * **How to use:** catch it in the outbox relay; the original error is its `cause`.
 * **Where to use:** thrown by {@link KafkaProducerService.publish}.
 * **Design:** a typed error with a cause chain.
 */
export class KafkaPublishError extends Error {
	public readonly topic: string;
	public readonly eventId: string;

	/**
	 * Names the topic and event, keeping the client's error as `cause`.
	 *
	 * **How to use:** thrown by the producer; never constructed by callers.
	 * **Where to use:** `publish` only.
	 * **Design:** typed error constructor.
	 */
	public constructor(topic: string, eventId: string, options: { readonly cause: Error }) {
		super(`Kafka publish of event ${eventId} to ${topic} failed: ${options.cause.message}`, options);
		this.name = "KafkaPublishError";
		this.topic = topic;
		this.eventId = eventId;
	}
}

/**
 * Routes the client's own diagnostics into a Nest logger (structured, one
 * line each). A summary line of an aggregated retry storm carries
 * `repeatCount` / `repeatWindowMs`.
 *
 * **How to use:** `new AggregatingKafkaLogSink(nestKafkaLogSink(logger))`.
 * **Where to use:** wiring a Kafka client's diagnostics in a Nest service.
 * **Design:** Adapter (Nest `Logger` → `KafkaLogSink`).
 */
export function nestKafkaLogSink(logger: Logger): KafkaLogSink {
	return kafkaLogSinkFrom({
		error: (entry: KafkaClientLogEntry): void => {
			logger.error(JSON.stringify(entry));
		},
		warn: (entry: KafkaClientLogEntry): void => {
			logger.warn(JSON.stringify(entry));
		},
		info: (entry: KafkaClientLogEntry): void => {
			logger.log(JSON.stringify(entry));
		},
		debug: (entry: KafkaClientLogEntry): void => {
			logger.debug(JSON.stringify(entry));
		},
	});
}

/**
 * Resolves after `delayMs`, or as soon as `signal` aborts (shutdown) — never rejects.
 *
 * **Design:** cancellable delay (no timer outlives shutdown).
 */
function waitOrAbort(delayMs: number, signal: AbortSignal): Promise<void> {
	return new Promise<void>((resolve): void => {
		if (signal.aborted) {
			resolve();
			return;
		}
		const finish = (): void => {
			clearTimeout(timer);
			signal.removeEventListener("abort", finish);
			resolve();
		};
		const timer = setTimeout(finish, delayMs);
		signal.addEventListener("abort", finish, { once: true });
	});
}

/** The producer and admin clients, keyed and valued as strings. */
type StringProducer = Producer<string, string, string, string>;

/**
 * Publishes validated JSON envelopes to Kafka (`@platformatic/kafka`, pure JavaScript).
 *
 * - Boot never waits for Kafka: `onModuleInit` starts a background connect
 *   loop and returns. Each attempt needs real round trips (a topic listing
 *   through the admin client, the producer's API versions), each bounded by
 *   {@link KAFKA_HEALTH_PROBE_TIMEOUT_MS}; failures are retried with capped
 *   exponential backoff + jitter (`kafkaConnectBackoff`). Until the first
 *   success the state is `connecting`, health is DOWN with the last failure,
 *   and `publish()` rejects (the outbox keeps its rows). Shutdown cancels the loop.
 * - Idempotent producer, `acks = all`: a retried send never duplicates a
 *   record inside one producer session.
 * - Topics are never auto-created — they are provisioned explicitly.
 * - Keys map to partitions with the Java client's murmur2 hashing, so every
 *   client puts a key on the same partition.
 * - `publish()` resolves only once the broker acknowledged the record, and
 *   REJECTS with a typed error otherwise: disabled, not connected, or not
 *   acknowledged within `kafkaDeliveryTimeoutMs`. It never reports a
 *   success it did not get.
 *
 * **How to use:** inject it and `await producer.publish(topic, envelope, partitionKey)`.
 * **Where to use:** the outbox relay (never directly from a use case — events go through the outbox).
 * **Design:** a state machine (`KafkaProducerState`) behind a small public API; lifecycle hooks own connect and
 * close; failures are typed errors (fail fast, never a false success).
 */
@Injectable()
export class KafkaProducerService implements OnModuleInit, OnApplicationShutdown {
	private readonly _logger: Logger = new Logger(KafkaProducerService.name);
	private _producer: StringProducer | null = null;
	private _admin: Admin | null = null;
	/** Collapses the client's retry storms; flushed (never dropped) when the client shuts down. */
	private _clientLogs: AggregatingKafkaLogSink | null = null;
	private _state: KafkaProducerState;
	/** Why the last connect attempt failed; `null` once connected. */
	private _lastConnectFailure: string | null = null;
	private _failedConnectAttempts = 0;
	private _connectLoop: Promise<void> | null = null;
	private readonly _shutdown: AbortController = new AbortController();
	private readonly _options: ResolvedMessagingOptions;

	/**
	 * Starts `disabled` without brokers, `idle` with them.
	 *
	 * **How to use:** built by Nest.
	 * **Where to use:** the Kafka module.
	 * **Design:** constructor injection.
	 */
	public constructor(@Inject(MESSAGING_OPTIONS) options: ResolvedMessagingOptions) {
		this._options = options;
		this._state = options.kafkaBrokers === undefined ? "disabled" : "idle";
	}

	/**
	 * Whether brokers are configured.
	 *
	 * **How to use:** `producer.isEnabled()`.
	 * **Where to use:** health checks, feature checks.
	 * **Design:** query.
	 */
	public isEnabled(): boolean {
		return this._options.kafkaBrokers !== undefined;
	}

	/**
	 * The producer's current state.
	 *
	 * **How to use:** `producer.getState()`.
	 * **Where to use:** health reports.
	 * **Design:** query over the state machine.
	 */
	public getState(): KafkaProducerState {
		return this._state;
	}

	/**
	 * Whether the producer is connected.
	 *
	 * **How to use:** `if (!producer.isConnected()) defer()`.
	 * **Where to use:** callers that can wait for a connection.
	 * **Design:** query over the state machine.
	 */
	public isConnected(): boolean {
		return this._state === "connected";
	}

	/**
	 * Failed connect attempts since boot (reset once connected).
	 *
	 * **How to use:** `producer.getFailedConnectAttempts()`.
	 * **Where to use:** metrics and health reports.
	 * **Design:** query.
	 */
	public getFailedConnectAttempts(): number {
		return this._failedConnectAttempts;
	}

	/**
	 * Creates the clients and starts the background connect loop, then returns at once — an unreachable broker never
	 * blocks boot.
	 *
	 * **How to use:** called by Nest at start-up.
	 * **Where to use:** module initialisation.
	 * **Design:** lifecycle hook (non-blocking start).
	 */
	public onModuleInit(): void {
		const brokers = this._options.kafkaBrokers;
		if (brokers === undefined || this._connectLoop !== null) {
			return;
		}
		const clientLogs = new AggregatingKafkaLogSink(nestKafkaLogSink(this._logger));
		this._clientLogs = clientLogs;
		// One attempt of a send never outlasts the delivery budget (the deadline in `publish` bounds the retries).
		const requestTimeoutMs = Math.min(DEFAULT_KAFKA_REQUEST_TIMEOUT_MS, this._options.kafkaDeliveryTimeoutMs);
		const connection = { clientId: this._options.clientId, brokers, security: this._options.kafkaSecurity, requestTimeoutMs };
		const producer: StringProducer = new Producer({
			...buildKafkaClientOptions(connection),
			idempotent: true,
			acks: ProduceAcks.ALL,
			autocreateTopics: false,
			partitioner: compatibilityPartitioner,
			serializers: stringSerializers,
		});
		const admin = new Admin(buildKafkaClientOptions(connection));
		observeKafkaClient(producer, clientLogs, PRODUCER_NAMESPACE);
		observeKafkaClient(admin, clientLogs, ADMIN_NAMESPACE);
		this._producer = producer;
		this._admin = admin;
		this._state = "connecting";
		this._connectLoop = this.connectUntilReady(producer, admin, brokers);
	}

	/**
	 * Cancels the connect loop (waits at most for the attempt in flight), then closes the clients. It runs in the
	 * last shutdown phase: the queue workers that publish (the outbox relay) have finished their jobs by then, so
	 * no in-flight publish loses its producer.
	 *
	 * **How to use:** called by Nest on `app.close()`.
	 * **Where to use:** application shutdown only.
	 * **Design:** lifecycle hook (last phase).
	 */
	public async onApplicationShutdown(): Promise<void> {
		if (this._state === "disabled") {
			return;
		}
		this._state = "disconnecting";
		this._shutdown.abort();
		try {
			await this._connectLoop;
			if (this._producer !== null) {
				await this._producer.close();
			}
			if (this._admin !== null) {
				await this._admin.close();
			}
		} finally {
			this._clientLogs?.dispose();
			this._clientLogs = null;
			this._connectLoop = null;
			this._admin = null;
			this._producer = null;
			this._state = "disconnected";
		}
	}

	/**
	 * Retries {@link attemptConnect} with capped, jittered backoff until it succeeds or shutdown starts.
	 *
	 * **Design:** background retry loop (cancellable).
	 */
	private async connectUntilReady(producer: StringProducer, admin: Admin, brokers: readonly string[]): Promise<void> {
		const signal = this._shutdown.signal;
		while (!this.isShuttingDown()) {
			try {
				await this.attemptConnect(producer, admin);
			} catch (error) {
				this._failedConnectAttempts += 1;
				this._lastConnectFailure = caughtValueMessage(CaughtValueSchema.safeParse(error).data);
				const retryInMs = kafkaConnectRetryDelayMs(this._options.kafkaConnectBackoff, this._failedConnectAttempts, Math.random);
				this._logger.warn(JSON.stringify({ event: "kafka.connect_failed", attempt: this._failedConnectAttempts, retryInMs, error: this._lastConnectFailure }));
				await waitOrAbort(retryInMs, signal);
				continue;
			}
			if (!this.isShuttingDown()) {
				this._state = "connected";
				this._lastConnectFailure = null;
				this._failedConnectAttempts = 0;
				this._logger.log(JSON.stringify({ event: "kafka.producer_connected", brokers }));
			}
			return;
		}
	}

	/**
	 * Read through a method: the flag flips while the connect loop awaits.
	 *
	 * **Design:** query (defeats stale narrowing across awaits).
	 */
	private isShuttingDown(): boolean {
		return this._shutdown.signal.aborted;
	}

	/**
	 * One attempt: a topic listing through the admin client (the same probe as
	 * {@link ping}), then the producer's own API-versions round trip — so the
	 * producer's connection (and its TLS / SASL handshake) is proven, not only the admin's.
	 *
	 * **Design:** one bounded probe step of the connect loop.
	 */
	private async attemptConnect(producer: StringProducer, admin: Admin): Promise<void> {
		await withKafkaDeadline(admin.listTopics(), "Kafka topic listing", KAFKA_HEALTH_PROBE_TIMEOUT_MS);
		if (this.isShuttingDown()) {
			return;
		}
		await withKafkaDeadline(producer.listApis(), "Kafka producer handshake", KAFKA_HEALTH_PROBE_TIMEOUT_MS);
	}

	/**
	 * Publish one envelope. Resolves only after the broker acknowledged it.
	 *
	 * @throws {KafkaProducerDisabledError} no brokers configured.
	 * @throws {KafkaProducerNotConnectedError} not connected (yet / any more).
	 * @throws {KafkaPublishError} the broker did not acknowledge the record in time.
	 *
	 * **How to use:** `await producer.publish("rewards.claimed", envelope, tenantId)`.
	 * **Where to use:** the outbox relay.
	 * **Design:** command with explicit failure types; the envelope is validated with zod before sending.
	 */
	public async publish(topic: string, envelope: MessageEnvelope, partitionKey: string | null = null): Promise<void> {
		if (this._state === "disabled") {
			throw new KafkaProducerDisabledError(topic);
		}
		const producer = this._producer;
		if (this._state !== "connected" || producer === null) {
			throw new KafkaProducerNotConnectedError(topic, this._state);
		}
		const validated = MessageEnvelopeSchema.parse(envelope);
		const messageKey = partitionKey ?? validated.correlationId ?? validated.type;
		try {
			await withKafkaDeadline(
				producer.send({
					messages: [
						{
							topic,
							key: messageKey,
							value: JSON.stringify(validated),
							headers: {
								[KAFKA_EVENT_ID_HEADER]: validated.eventId,
								[KAFKA_EVENT_TYPE_HEADER]: validated.type,
							},
						},
					],
				}),
				`Kafka publish to ${topic}`,
				this._options.kafkaDeliveryTimeoutMs,
			);
		} catch (error) {
			throw new KafkaPublishError(topic, validated.eventId, { cause: caughtValueError(CaughtValueSchema.safeParse(error).data) });
		}
	}

	/**
	 * Broker reachability: the producer is connected AND a topic listing
	 * answers within {@link KAFKA_HEALTH_PROBE_TIMEOUT_MS}. The failure reason
	 * is kept for the health report.
	 *
	 * **How to use:** `const result = await producer.ping()`.
	 * **Where to use:** the Kafka health indicator.
	 * **Design:** bounded probe returning a result union (never throws).
	 */
	public async ping(): Promise<KafkaPingResult> {
		const admin = this._admin;
		if (this._state !== "connected" || admin === null) {
			return { reachable: false, reason: this._lastConnectFailure === null ? `producer ${this._state}` : `producer ${this._state}: ${this._lastConnectFailure}` };
		}
		try {
			await withKafkaDeadline(admin.listTopics(), "Kafka topic listing", KAFKA_HEALTH_PROBE_TIMEOUT_MS);
			return { reachable: true };
		} catch (error) {
			return { reachable: false, reason: caughtValueMessage(CaughtValueSchema.safeParse(error).data) };
		}
	}
}

/** Outcome of {@link KafkaProducerService.ping}. */
export type KafkaPingResult = { readonly reachable: true } | { readonly reachable: false; readonly reason: string };

/** What the health check reads of the producer. */
export type KafkaHealthSource = Pick<KafkaProducerService, "isEnabled" | "ping" | "getState">;

/**
 * Kafka's health: disabled → healthy (nothing to check); enabled → connected and the broker answers.
 *
 * **How to use:** inject it into the deep health check.
 * **Where to use:** provided by the Kafka module when brokers are configured.
 * **Design:** implements {@link MessagingHealthIndicator}; Interface Segregation (`KafkaHealthSource`: three calls).
 */
@Injectable()
export class KafkaHealthIndicator implements MessagingHealthIndicator {
	private _lastFailure: string | null = null;
	private readonly _producer: KafkaHealthSource;

	/**
	 * Binds the indicator to the producer (the explicit token, with a type-only parameter).
	 *
	 * **How to use:** built by Nest.
	 * **Where to use:** the Kafka module.
	 * **Design:** constructor injection.
	 */
	public constructor(@Inject(KafkaProducerService) producer: KafkaHealthSource) {
		this._producer = producer;
	}

	/**
	 * True when disabled, or when the broker answers a ping (the failure is kept for the report).
	 *
	 * **How to use:** `await indicator.isHealthy()`.
	 * **Where to use:** the deep health check.
	 * **Design:** port method.
	 */
	public async isHealthy(): Promise<boolean> {
		if (!this._producer.isEnabled()) {
			return true;
		}
		const result = await this._producer.ping();
		this._lastFailure = result.reachable ? null : result.reason;
		return result.reachable;
	}

	/**
	 * Backend, whether brokers are configured (never their addresses), state and the last failure.
	 *
	 * **How to use:** `await indicator.getReport()`.
	 * **Where to use:** the deep health check.
	 * **Design:** port method.
	 */
	public getReport(): Promise<Record<string, string>> {
		if (!this._producer.isEnabled()) {
			return Promise.resolve({ backend: "disabled", brokers: "disabled", state: "disabled" });
		}
		return Promise.resolve({
			backend: KAFKA_CLIENT_BACKEND,
			brokers: "configured",
			state: this._producer.getState(),
			...(this._lastFailure === null ? {} : { lastFailure: this._lastFailure }),
		});
	}
}
