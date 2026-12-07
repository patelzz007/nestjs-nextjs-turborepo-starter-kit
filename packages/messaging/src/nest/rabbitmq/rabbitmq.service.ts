import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";

import type { MessagingHealthIndicator } from "../../core/health";

import { type ResolvedMessagingOptions } from "../messaging-options";
import { MESSAGING_OPTIONS } from "../tokens";

/**
 * RabbitMQ placeholder — URL is read and surfaced for health/docs.
 * Wire `amqplib` consumers here when a non-Node worker is needed.
 *
 * **How to use:** inject `RabbitMqService` and ask `isEnabled()`.
 * **Where to use:** provided by {@link registerRabbitMqInfrastructureModule} when a URL is set.
 * **Design:** a placeholder service (the extension point for future consumers).
 */
@Injectable()
export class RabbitMqService implements OnModuleInit {
	private readonly _logger: Logger = new Logger(RabbitMqService.name);
	private readonly _options: ResolvedMessagingOptions;

	/**
	 * Keeps the resolved options.
	 *
	 * **How to use:** built by Nest.
	 * **Where to use:** the RabbitMQ module.
	 * **Design:** constructor injection.
	 */
	public constructor(@Inject(MESSAGING_OPTIONS) options: ResolvedMessagingOptions) {
		this._options = options;
	}

	/**
	 * Whether a RabbitMQ URL is configured.
	 *
	 * **How to use:** `rabbit.isEnabled()`.
	 * **Where to use:** health reports, feature checks.
	 * **Design:** query.
	 */
	public isEnabled(): boolean {
		return this._options.rabbitmqUrl !== undefined;
	}

	/**
	 * Logs that the URL is set but no consumer is wired yet.
	 *
	 * **How to use:** called by Nest at start-up.
	 * **Where to use:** module initialisation.
	 * **Design:** lifecycle hook.
	 */
	public onModuleInit(): void {
		if (!this.isEnabled()) {
			return;
		}
		this._logger.log("RabbitMQ URL is configured — no API consumers wired yet (see docs/adr/rabbitmq-placeholder.md)");
	}
}

/**
 * No-op when RabbitMQ URL is unset.
 *
 * **How to use:** bound as `RabbitMqService` by the module when disabled.
 * **Where to use:** never directly.
 * **Design:** Null Object.
 */
@Injectable()
export class DisabledRabbitMqService {
	/**
	 * Always false.
	 *
	 * **How to use:** `rabbit.isEnabled()`.
	 * **Where to use:** wherever `RabbitMqService.isEnabled` is asked.
	 * **Design:** Null Object method.
	 */
	public isEnabled(): boolean {
		return false;
	}
}

/**
 * RabbitMQ's health: always healthy (a placeholder), reporting whether a URL is configured.
 *
 * **How to use:** inject it into the deep health check.
 * **Where to use:** provided by the RabbitMQ module.
 * **Design:** implements {@link MessagingHealthIndicator}; Interface Segregation (needs only `isEnabled`).
 */
@Injectable()
export class RabbitMqHealthIndicator implements MessagingHealthIndicator {
	private readonly _rabbit: Pick<RabbitMqService, "isEnabled">;

	/**
	 * Binds the indicator to the service (the explicit token, with a type-only parameter).
	 *
	 * **How to use:** built by Nest.
	 * **Where to use:** the RabbitMQ module.
	 * **Design:** constructor injection.
	 */
	public constructor(@Inject(RabbitMqService) rabbit: Pick<RabbitMqService, "isEnabled">) {
		this._rabbit = rabbit;
	}

	/**
	 * Always healthy.
	 *
	 * **How to use:** `await indicator.isHealthy()`.
	 * **Where to use:** the deep health check.
	 * **Design:** port method.
	 */
	public isHealthy(): Promise<boolean> {
		return Promise.resolve(true);
	}

	/**
	 * `placeholder` / `disabled`, and whether the URL is set (never the URL itself).
	 *
	 * **How to use:** `await indicator.getReport()`.
	 * **Where to use:** the deep health check.
	 * **Design:** port method.
	 */
	public getReport(): Promise<Record<string, string>> {
		return Promise.resolve({
			backend: this._rabbit.isEnabled() ? "placeholder" : "disabled",
			url: this._rabbit.isEnabled() ? "configured" : "unset",
		});
	}
}
