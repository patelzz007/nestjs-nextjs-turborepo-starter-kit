import { DynamicModule, Module } from "@nestjs/common";

import { type ResolvedMessagingOptions } from "../messaging-options";

import { KafkaHealthIndicator, KafkaProducerService } from "./kafka-producer.service";

/**
 * The Kafka producer module (global).
 *
 * **How to use:** import `registerKafkaInfrastructureModule(resolved)`.
 * **Where to use:** the service's root module.
 * **Design:** the static anchor of a dynamic module.
 */
@Module({})
export class KafkaInfrastructureModule {}

/**
 * The Kafka module for `options`: the producer alone (disabled) without brokers, the producer and its health
 * indicator with them.
 *
 * **How to use:** `imports: [registerKafkaInfrastructureModule(resolved)]`.
 * **Where to use:** the service's root module.
 * **Design:** Factory of a Nest dynamic module.
 */
export function registerKafkaInfrastructureModule(options: ResolvedMessagingOptions): DynamicModule {
	if (options.kafkaBrokers === undefined) {
		return {
			module: KafkaInfrastructureModule,
			global: true,
			// Without brokers the producer starts (and stays) "disabled": publish refuses, ping reports it, lifecycle is a no-op.
			providers: [KafkaProducerService],
			exports: [KafkaProducerService],
		};
	}

	return {
		module: KafkaInfrastructureModule,
		global: true,
		providers: [KafkaProducerService, KafkaHealthIndicator],
		exports: [KafkaProducerService, KafkaHealthIndicator],
	};
}
