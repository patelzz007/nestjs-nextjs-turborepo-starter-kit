import { DynamicModule, Module } from "@nestjs/common";

import { type ResolvedMessagingOptions } from "../messaging-options";

import { DisabledRabbitMqService, RabbitMqHealthIndicator, RabbitMqService } from "./rabbitmq.service";

/**
 * The RabbitMQ placeholder module (global).
 *
 * **How to use:** import `registerRabbitMqInfrastructureModule(resolved)`.
 * **Where to use:** the service's root module.
 * **Design:** the static anchor of a dynamic module.
 */
@Module({})
export class RabbitMqInfrastructureModule {}

/**
 * The RabbitMQ module for `options`: the disabled service when no URL is set, the placeholder service otherwise.
 *
 * **How to use:** `imports: [registerRabbitMqInfrastructureModule(resolved)]`.
 * **Where to use:** the service's root module.
 * **Design:** Factory of a Nest dynamic module; Null Object when disabled.
 */
export function registerRabbitMqInfrastructureModule(options: ResolvedMessagingOptions): DynamicModule {
	if (options.rabbitmqUrl === undefined) {
		return {
			module: RabbitMqInfrastructureModule,
			global: true,
			providers: [DisabledRabbitMqService, { provide: RabbitMqService, useExisting: DisabledRabbitMqService }, RabbitMqHealthIndicator],
			exports: [RabbitMqService, RabbitMqHealthIndicator],
		};
	}

	return {
		module: RabbitMqInfrastructureModule,
		global: true,
		providers: [RabbitMqService, RabbitMqHealthIndicator],
		exports: [RabbitMqService, RabbitMqHealthIndicator],
	};
}
