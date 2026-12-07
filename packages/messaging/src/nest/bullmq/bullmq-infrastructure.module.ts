import { DynamicModule, Inject, Injectable, Module } from "@nestjs/common";
import { BullModule, getQueueToken } from "@nestjs/bullmq";
import { Queue } from "bullmq";

import type { MessagingHealthIndicator } from "../../core/health";
import { createBullMqConnection } from "../../core/redis";

import { type ResolvedMessagingOptions } from "../messaging-options";
import { MESSAGING_OPTIONS, MESSAGING_QUEUE_NAMES } from "../tokens";

/**
 * BullMQ's health: healthy when a cheap read of the health queue succeeds (or BullMQ is not configured).
 *
 * **How to use:** inject it into the service's health check (`/health/deep`).
 * **Where to use:** provided by {@link registerBullMqInfrastructureModule}.
 * **Design:** implements the {@link MessagingHealthIndicator} port; Interface Segregation (it needs only
 * `getJobCounts` of a queue).
 */
@Injectable()
export class BullMqHealthIndicator implements MessagingHealthIndicator {
	private readonly _options: ResolvedMessagingOptions;
	/** The queue it probes; only its job counts are read. */
	private readonly _healthQueue: Pick<Queue, "getJobCounts">;

	/**
	 * Binds the indicator to the resolved options and the probed queue.
	 *
	 * **How to use:** built by the module's factory provider.
	 * **Where to use:** the BullMQ module only.
	 * **Design:** constructor injection.
	 */
	public constructor(@Inject(MESSAGING_OPTIONS) options: ResolvedMessagingOptions, healthQueue: Pick<Queue, "getJobCounts">) {
		this._options = options;
		this._healthQueue = healthQueue;
	}

	/**
	 * Whether BullMQ is configured (a Redis URL is set).
	 *
	 * **How to use:** `indicator.isEnabled()`.
	 * **Where to use:** health reports.
	 * **Design:** query.
	 */
	public isEnabled(): boolean {
		return this._options.redisUrl !== undefined;
	}

	/**
	 * True when disabled, or when the health queue answers.
	 *
	 * **How to use:** `await indicator.isHealthy()`.
	 * **Where to use:** the deep health check.
	 * **Design:** port method (a failure is `false`, never a throw).
	 */
	public async isHealthy(): Promise<boolean> {
		if (!this.isEnabled()) {
			return true;
		}
		try {
			await this._healthQueue.getJobCounts();
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * The BullMQ section of the deep health report.
	 *
	 * **How to use:** `await indicator.getReport()`.
	 * **Where to use:** the deep health check.
	 * **Design:** port method delegating to {@link bullMqHealthReport}.
	 */
	public getReport(): Promise<Record<string, string>> {
		return Promise.resolve(bullMqHealthReport(this._options));
	}
}

/**
 * The BullMQ section of the deep health report. Never the Redis URL itself: it
 * can carry credentials and `/health/deep` is public — `configured` / `unset`
 * only, like the Kafka and RabbitMQ reports.
 *
 * **How to use:** `bullMqHealthReport(options)`.
 * **Where to use:** health reports (also without an indicator).
 * **Design:** pure function (security: no URL, no credentials).
 */
export function bullMqHealthReport(options: Pick<ResolvedMessagingOptions, "redisUrl" | "bullPrefix">): Record<string, string> {
	const isConfigured: boolean = options.redisUrl !== undefined;
	return {
		backend: isConfigured ? "bullmq" : "disabled",
		redis: isConfigured ? "configured" : "unset",
		prefix: options.bullPrefix,
	};
}

/**
 * Registers BullMQ root + all configured queue names.
 *
 * Shutdown needs nothing from the application: `@nestjs/bullmq` closes every worker in `onModuleDestroy` and
 * `Worker.close()` waits for the jobs they are running, while the connections those jobs use (database, Kafka,
 * Redis) close in `onApplicationShutdown`, the last phase (ADR 095). `app.close()` alone is a graceful shutdown.
 *
 * **How to use:** import `registerBullMqInfrastructureModule(resolveMessagingOptions(options))`.
 * **Where to use:** the service's root module.
 * **Design:** the static anchor of a dynamic module (the providers come from the register function).
 */
@Module({})
export class BullMqInfrastructureModule {}

/**
 * The BullMQ module for `options`: an empty module when Redis is unset, else BullMQ root + every queue + the health
 * indicator.
 *
 * **How to use:** `imports: [registerBullMqInfrastructureModule(resolved)]`.
 * **Where to use:** the service's root module.
 * **Design:** Factory of a Nest dynamic module (configuration in, providers out).
 */
export function registerBullMqInfrastructureModule(options: ResolvedMessagingOptions): DynamicModule {
	if (options.redisUrl === undefined) {
		return { module: BullMqInfrastructureModule };
	}

	const queueRegistrations = options.queueNames.map((name) => ({ name }));
	const healthQueueName = options.healthQueueName;
	if (healthQueueName === undefined) {
		throw new Error("BullMqInfrastructureModule requires at least one queue name");
	}

	return {
		module: BullMqInfrastructureModule,
		imports: [
			BullModule.forRoot({
				connection: createBullMqConnection(options.redisUrl),
				prefix: options.bullPrefix,
			}),
			BullModule.registerQueue(...queueRegistrations),
		],
		providers: [
			{
				provide: MESSAGING_QUEUE_NAMES,
				useValue: options.queueNames,
			},
			{
				provide: BullMqHealthIndicator,
				useFactory: (resolved: ResolvedMessagingOptions, queue: Queue): BullMqHealthIndicator => new BullMqHealthIndicator(resolved, queue),
				inject: [MESSAGING_OPTIONS, getQueueToken(healthQueueName)],
			},
		],
		exports: [BullModule, BullMqHealthIndicator, MESSAGING_QUEUE_NAMES],
	};
}
