import { type DynamicModule, type FactoryProvider, type InjectionToken, Logger, type Provider } from "@nestjs/common";
import type { Queue } from "bullmq";
import Redis from "ioredis";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmptyQueuePayloadSchema } from "../../core/bullmq";
import { createBullMqConnection, createRedisClientOptions } from "../../core/redis";
import { DeadLetterReasonSchema } from "../../inbox/inbox";
import { KAFKA_PLAINTEXT_SECURITY } from "../../kafka/kafka-security";
import { BullMqHealthIndicator, BullMqInfrastructureModule, registerBullMqInfrastructureModule } from "../bullmq/bullmq-infrastructure.module";
import { MONITORED_WORKER_OPTIONS } from "../bullmq/monitored-worker-options";
import { registerMessagingInfrastructureModule } from "../index";
import { KafkaHealthIndicator, KafkaProducerService } from "../kafka/kafka-producer.service";
import { registerKafkaInfrastructureModule } from "../kafka/kafka-infrastructure.module";
import { type MessagingModuleOptions, resolveMessagingOptions } from "../messaging-options";
import { registerRabbitMqInfrastructureModule } from "../rabbitmq/rabbitmq-infrastructure.module";
import { DisabledRabbitMqService, RabbitMqHealthIndicator, RabbitMqService } from "../rabbitmq/rabbitmq.service";
import { registerRedisInfrastructureModule } from "../redis/redis-infrastructure.module";
import { MESSAGING_OPTIONS, MESSAGING_QUEUE_NAMES, REDIS_PUBLISHER, REDIS_SUBSCRIBER } from "../tokens";

afterEach((): void => {
	vi.restoreAllMocks();
});

/** Nothing configured: every backend disabled. */
const DISABLED: MessagingModuleOptions = {
	clientId: "test-api",
	connectionName: "test-api",
	queueNames: ["emails", "reports"],
	redisUrl: undefined,
	kafkaBrokers: undefined,
	kafkaSecurity: KAFKA_PLAINTEXT_SECURITY,
	kafkaDeliveryTimeoutMs: 5_000,
	rabbitmqUrl: undefined,
};

/** The factory a dynamic module registers for `token`. */
function factoryFor(module: DynamicModule, token: InjectionToken): FactoryProvider {
	const provider = (module.providers ?? []).find((candidate: Provider): boolean => "provide" in candidate && candidate.provide === token);
	if (provider === undefined || !("useFactory" in provider)) {
		throw new Error(`no factory for ${String(token)}`);
	}
	return provider;
}

describe("registerMessagingInfrastructureModule", () => {
	it("provides the resolved options globally and imports the Redis, BullMQ, Kafka and RabbitMQ modules", () => {
		const module = registerMessagingInfrastructureModule(DISABLED);

		expect(module.global).toBe(true);
		expect(module.providers).toEqual([{ provide: MESSAGING_OPTIONS, useValue: resolveMessagingOptions(DISABLED) }]);
		expect(module.imports).toHaveLength(4);
		expect(module.exports).toContain(MESSAGING_OPTIONS);
	});
});

describe("RabbitMQ (placeholder)", () => {
	it("stands in a disabled service when no URL is set", () => {
		const module = registerRabbitMqInfrastructureModule(resolveMessagingOptions(DISABLED));

		expect(module.providers).toContainEqual({ provide: RabbitMqService, useExisting: DisabledRabbitMqService });
		expect(new DisabledRabbitMqService().isEnabled()).toBe(false);
	});

	it("is enabled by a URL, says so at start, and reports configured without echoing the URL", async () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		const options = resolveMessagingOptions({ ...DISABLED, rabbitmqUrl: "amqp://user:secret@rabbit.test:5672" });
		const service = new RabbitMqService(options);
		const health = new RabbitMqHealthIndicator(service);

		service.onModuleInit();

		expect(registerRabbitMqInfrastructureModule(options).providers).toEqual([RabbitMqService, RabbitMqHealthIndicator]);
		expect(service.isEnabled()).toBe(true);
		expect(log).toHaveBeenCalledTimes(1);
		expect(await health.isHealthy()).toBe(true);
		expect(await health.getReport()).toEqual({ backend: "placeholder", url: "configured" });
		expect(JSON.stringify(await health.getReport())).not.toContain("secret");
	});

	it("says nothing at start and reports disabled without a URL", async () => {
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		const service = new RabbitMqService(resolveMessagingOptions(DISABLED));

		service.onModuleInit();

		expect(log).not.toHaveBeenCalled();
		expect(await new RabbitMqHealthIndicator(service).getReport()).toEqual({ backend: "disabled", url: "unset" });
	});
});

describe("Kafka module", () => {
	it("adds the health indicator only when brokers are configured", () => {
		const configured = registerKafkaInfrastructureModule(resolveMessagingOptions({ ...DISABLED, kafkaBrokers: ["kafka.test:9092"] }));
		const disabled = registerKafkaInfrastructureModule(resolveMessagingOptions(DISABLED));

		expect(configured.providers).toEqual([KafkaProducerService, KafkaHealthIndicator]);
		expect(disabled.providers).toEqual([KafkaProducerService]);
	});
});

describe("Redis module", () => {
	it("creates no clients without a URL", () => {
		const module = registerRedisInfrastructureModule(resolveMessagingOptions(DISABLED));

		expect(factoryFor(module, REDIS_PUBLISHER).useFactory()).toBeNull();
		expect(factoryFor(module, REDIS_SUBSCRIBER).useFactory()).toBeNull();
	});

	it("creates a lazily connecting publisher and subscriber, named and with TLS for rediss://", () => {
		const module = registerRedisInfrastructureModule(resolveMessagingOptions({ ...DISABLED, redisUrl: "rediss://cache.test:6380" }));
		const clients = [factoryFor(module, REDIS_PUBLISHER).useFactory(), factoryFor(module, REDIS_SUBSCRIBER).useFactory()];

		for (const client of clients) {
			expect(client).toBeInstanceOf(Redis);
			if (client instanceof Redis) {
				expect(client.status).toBe("wait");
				expect(client.options.connectionName).toBe("test-api");
				expect(client.options.tls).toEqual({});
				client.disconnect();
			}
		}
	});
});

describe("createRedisClientOptions", () => {
	it("fails fast (one retry, a 10 s connect timeout) and connects only when used", () => {
		expect(createRedisClientOptions({ redisUrl: "redis://cache.test:6379", connectionName: "api" })).toEqual({
			lazyConnect: true,
			maxRetriesPerRequest: 1,
			enableReadyCheck: true,
			connectTimeout: 10_000,
			connectionName: "api",
		});
	});

	it("uses TLS only for rediss://", () => {
		expect(createRedisClientOptions({ redisUrl: "rediss://cache.test:6380", connectionName: "api" }).tls).toEqual({});
		expect(createRedisClientOptions({ redisUrl: "redis://cache.test:6379", connectionName: "api" })).not.toHaveProperty("tls");
	});

	it("gives BullMQ the same URL with unlimited retries per request (its workers block on Redis)", () => {
		expect(createBullMqConnection("redis://cache.test:6379")).toEqual({ url: "redis://cache.test:6379", maxRetriesPerRequest: null });
	});
});

describe("BullMQ module", () => {
	it("registers nothing without Redis", () => {
		expect(registerBullMqInfrastructureModule(resolveMessagingOptions(DISABLED))).toEqual({ module: BullMqInfrastructureModule });
	});

	it("refuses Redis without a single queue to register", () => {
		expect(() => registerBullMqInfrastructureModule(resolveMessagingOptions({ ...DISABLED, redisUrl: "redis://cache.test:6379", queueNames: [] }))).toThrow(
			"BullMqInfrastructureModule requires at least one queue name",
		);
	});

	it("registers every queue and a health indicator on the first one", () => {
		const options = resolveMessagingOptions({ ...DISABLED, redisUrl: "redis://cache.test:6379" });
		const module = registerBullMqInfrastructureModule(options);
		const queue: Pick<Queue, "getJobCounts"> = { getJobCounts: (): Promise<Record<string, number>> => Promise.resolve({ waiting: 0 }) };

		expect(module.imports).toHaveLength(2);
		expect(module.providers).toContainEqual({ provide: MESSAGING_QUEUE_NAMES, useValue: ["emails", "reports"] });
		expect(factoryFor(module, BullMqHealthIndicator).useFactory(options, queue)).toBeInstanceOf(BullMqHealthIndicator);
	});
});

describe("BullMqHealthIndicator", () => {
	const configured = resolveMessagingOptions({ ...DISABLED, redisUrl: "redis://cache.test:6379" });

	it("is healthy while the queue answers, and unhealthy when Redis does not", async () => {
		const answering = new BullMqHealthIndicator(configured, { getJobCounts: (): Promise<Record<string, number>> => Promise.resolve({}) });
		const down = new BullMqHealthIndicator(configured, { getJobCounts: (): Promise<Record<string, number>> => Promise.reject(new Error("ECONNREFUSED")) });

		expect(answering.isEnabled()).toBe(true);
		expect(await answering.isHealthy()).toBe(true);
		expect(await down.isHealthy()).toBe(false);
	});

	it("is healthy without asking Redis when BullMQ is disabled, and reports it disabled", async () => {
		const probe = vi.fn((): Promise<Record<string, number>> => Promise.resolve({}));
		const disabled = new BullMqHealthIndicator(resolveMessagingOptions(DISABLED), { getJobCounts: probe });

		expect(disabled.isEnabled()).toBe(false);
		expect(await disabled.isHealthy()).toBe(true);
		expect(probe).not.toHaveBeenCalled();
		expect(await disabled.getReport()).toEqual({ backend: "disabled", redis: "unset", prefix: "bull" });
	});
});

describe("small schemas and options", () => {
	it("accepts only an empty payload for a scheduler tick", () => {
		expect(EmptyQueuePayloadSchema.safeParse({}).success).toBe(true);
		expect(EmptyQueuePayloadSchema.safeParse({ extra: 1 }).success).toBe(false);
	});

	it("knows every reason a message is parked, and nothing else", () => {
		expect(DeadLetterReasonSchema.options).toEqual(["EMPTY_MESSAGE", "MALFORMED_JSON", "SCHEMA_VIOLATION", "PERMANENT_PROCESSING_ERROR", "RETRIES_EXHAUSTED"]);
		expect(DeadLetterReasonSchema.safeParse("TIMEOUT").success).toBe(false);
	});

	it("records an hour of per-minute metrics for every worker", () => {
		expect(MONITORED_WORKER_OPTIONS.metrics?.maxDataPoints).toBe(60);
	});
});
