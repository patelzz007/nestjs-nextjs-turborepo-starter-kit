import { DynamicModule, Module } from "@nestjs/common";

import { registerBullMqInfrastructureModule } from "./bullmq/bullmq-infrastructure.module";
import { registerKafkaInfrastructureModule } from "./kafka/kafka-infrastructure.module";
import { type MessagingModuleOptions, resolveMessagingOptions } from "./messaging-options";
import { registerRabbitMqInfrastructureModule } from "./rabbitmq/rabbitmq-infrastructure.module";
import { registerRedisInfrastructureModule } from "./redis/redis-infrastructure.module";
import { MESSAGING_OPTIONS } from "./tokens";

export { BullMqHealthIndicator, BullMqInfrastructureModule, registerBullMqInfrastructureModule } from "./bullmq/bullmq-infrastructure.module";
export { MONITORED_WORKER_OPTIONS } from "./bullmq/monitored-worker-options";
export { KafkaInfrastructureModule, registerKafkaInfrastructureModule } from "./kafka/kafka-infrastructure.module";
export {
	KAFKA_CLIENT_BACKEND,
	KAFKA_EVENT_ID_HEADER,
	KAFKA_EVENT_TYPE_HEADER,
	KAFKA_HEALTH_PROBE_TIMEOUT_MS,
	KafkaHealthIndicator,
	KafkaProducerDisabledError,
	KafkaProducerNotConnectedError,
	KafkaProducerService,
	KafkaPublishError,
	type KafkaPingResult,
	type KafkaProducerState,
} from "./kafka/kafka-producer.service";
export { RabbitMqInfrastructureModule, registerRabbitMqInfrastructureModule } from "./rabbitmq/rabbitmq-infrastructure.module";
export { DisabledRabbitMqService, RabbitMqHealthIndicator, RabbitMqService } from "./rabbitmq/rabbitmq.service";
export { RedisInfrastructureModule, registerRedisInfrastructureModule } from "./redis/redis-infrastructure.module";
export { REDIS_PUBLISHER, REDIS_SUBSCRIBER } from "./tokens";
export { MESSAGING_OPTIONS, MESSAGING_QUEUE_NAMES } from "./tokens";
export { type MessagingModuleOptions, type ResolvedMessagingOptions, resolveMessagingOptions } from "./messaging-options";

/**
 * The one messaging module (global) an application imports.
 *
 * **How to use:** `imports: [registerMessagingInfrastructureModule(options)]`.
 * **Where to use:** the service's root module.
 * **Design:** the static anchor of a dynamic module.
 */
@Module({})
export class MessagingInfrastructureModule {}

/**
 * One-call Nest wiring for Redis, BullMQ, Kafka, and RabbitMQ (placeholder).
 * Pass queue names + client id — no domain logic lives in this package.
 *
 * **How to use:** `registerMessagingInfrastructureModule({ clientId, connectionName, queueNames, redisUrl, kafkaBrokers, … })`.
 * **Where to use:** the service's root module, once.
 * **Design:** Facade over the four infrastructure modules (each a Factory of a dynamic module).
 */
export function registerMessagingInfrastructureModule(options: MessagingModuleOptions): DynamicModule {
	const resolved = resolveMessagingOptions(options);

	const imports = [
		registerRedisInfrastructureModule(resolved),
		registerBullMqInfrastructureModule(resolved),
		registerKafkaInfrastructureModule(resolved),
		registerRabbitMqInfrastructureModule(resolved),
	];

	return {
		module: MessagingInfrastructureModule,
		global: true,
		providers: [
			{
				provide: MESSAGING_OPTIONS,
				useValue: resolved,
			},
		],
		imports,
		exports: [MESSAGING_OPTIONS, ...imports],
	};
}
