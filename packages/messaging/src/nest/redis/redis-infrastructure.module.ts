import { DynamicModule, Global, Inject, Injectable, Logger, Module, type OnApplicationShutdown } from "@nestjs/common";
import Redis from "ioredis";

import { createRedisClientOptions } from "../../core/redis";

import { type ResolvedMessagingOptions } from "../messaging-options";
import { REDIS_PUBLISHER, REDIS_SUBSCRIBER } from "../tokens";
import { RedisClientSupervisor } from "./redis-client-supervisor";

/**
 * Owns the shared Redis clients' shutdown — the ONLY code that closes them
 * (consumers such as caches or the invalidation subscriber must never QUIT a
 * shared client).
 *
 * Ordered shutdown: Nest runs every `onModuleDestroy` (consumers stop timers,
 * unsubscribe, finish their last commands) BEFORE any `onApplicationShutdown`,
 * so the clients are closed here, last — subscriber first, then publisher —
 * and each close is awaited. Errors after the close started are expected and
 * logged at debug; a genuine connection error while running is logged at
 * ERROR (see RedisClientSupervisor).
 *
 * **How to use:** provided by {@link registerRedisInfrastructureModule}; nothing calls it directly.
 * **Where to use:** the Redis module only.
 * **Design:** Single Responsibility (the one owner of client shutdown); uses one {@link RedisClientSupervisor} per
 * client.
 */
@Injectable()
export class RedisConnectionLifecycleService implements OnApplicationShutdown {
	private readonly _logger: Logger = new Logger(RedisConnectionLifecycleService.name);
	/** Closed in this order: the subscriber (no more incoming messages), then the publisher. */
	private readonly _supervisors: readonly RedisClientSupervisor[];

	/**
	 * Supervises each configured client.
	 *
	 * **How to use:** built by Nest.
	 * **Where to use:** the Redis module.
	 * **Design:** constructor injection of both shared clients.
	 */
	public constructor(@Inject(REDIS_PUBLISHER) publisher: Redis | null, @Inject(REDIS_SUBSCRIBER) subscriber: Redis | null) {
		const clients: [Redis | null, string][] = [
			[subscriber, "subscriber"],
			[publisher, "publisher"],
		];
		this._supervisors = clients.flatMap(([client, label]): RedisClientSupervisor[] => (client === null ? [] : [new RedisClientSupervisor(client, label, this._logger)]));
	}

	/**
	 * Closes the subscriber, then the publisher, each awaited.
	 *
	 * **How to use:** called by Nest on `app.close()`.
	 * **Where to use:** application shutdown only.
	 * **Design:** lifecycle hook (last phase, after consumers stopped).
	 */
	public async onApplicationShutdown(): Promise<void> {
		for (const supervisor of this._supervisors) {
			await supervisor.close();
		}
	}
}

/**
 * The shared Redis clients module (global).
 *
 * **How to use:** import `registerRedisInfrastructureModule(resolved)`.
 * **Where to use:** the service's root module.
 * **Design:** the static anchor of a dynamic module.
 */
@Global()
@Module({})
export class RedisInfrastructureModule {}

/**
 * The publisher and subscriber clients (null when Redis is unset) and their shutdown owner.
 *
 * **How to use:** `imports: [registerRedisInfrastructureModule(resolved)]`; inject `REDIS_PUBLISHER` / `REDIS_SUBSCRIBER`.
 * **Where to use:** the service's root module.
 * **Design:** Factory of a Nest dynamic module; Null Object (null clients) when disabled.
 */
export function registerRedisInfrastructureModule(options: ResolvedMessagingOptions): DynamicModule {
	return {
		module: RedisInfrastructureModule,
		global: true,
		providers: [
			{
				provide: REDIS_PUBLISHER,
				useFactory: (): Redis | null => {
					if (options.redisUrl === undefined) {
						return null;
					}
					return new Redis(options.redisUrl, createRedisClientOptions({ redisUrl: options.redisUrl, connectionName: options.connectionName }));
				},
			},
			{
				provide: REDIS_SUBSCRIBER,
				useFactory: (): Redis | null => {
					if (options.redisUrl === undefined) {
						return null;
					}
					return new Redis(options.redisUrl, createRedisClientOptions({ redisUrl: options.redisUrl, connectionName: options.connectionName }));
				},
			},
			RedisConnectionLifecycleService,
		],
		exports: [REDIS_PUBLISHER, REDIS_SUBSCRIBER],
	};
}
