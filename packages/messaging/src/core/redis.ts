import type { RedisOptions } from "ioredis";

export interface RedisClientOptionsInput {
	readonly redisUrl: string;
	readonly connectionName: string;
}

/**
 * Options for `new Redis(url, options)`. `replyMapping` is left out on purpose:
 * ioredis types it `ReplyMappingMode | undefined` on `RedisOptions` but its
 * constructor only accepts an absent key, so under `exactOptionalPropertyTypes`
 * the full `RedisOptions` type is not assignable to the constructor. We never
 * set it.
 */
export type RedisClientOptions = Omit<RedisOptions, "replyMapping">;

/**
 * Shared ioredis options for cache pub/sub and BullMQ: lazy connect, one retry per request, TLS for `rediss://`.
 *
 * **How to use:** `new Redis(url, createRedisClientOptions({ redisUrl: url, connectionName: "my-api" }))`.
 * **Where to use:** every shared Redis client the service opens.
 * **Design:** pure function (one client configuration, DRY).
 */
export function createRedisClientOptions(input: RedisClientOptionsInput): RedisClientOptions {
	return {
		lazyConnect: true,
		maxRetriesPerRequest: 1,
		enableReadyCheck: true,
		connectTimeout: 10_000,
		connectionName: input.connectionName,
		...(input.redisUrl.startsWith("rediss://") ? { tls: {} } : {}),
	};
}

/**
 * BullMQ connection block derived from the same Redis URL (BullMQ needs `maxRetriesPerRequest: null`).
 *
 * **How to use:** `BullModule.forRoot({ connection: createBullMqConnection(url) })`.
 * **Where to use:** the BullMQ root module.
 * **Design:** pure function.
 */
export function createBullMqConnection(redisUrl: string): { url: string; maxRetriesPerRequest: null } {
	return {
		url: redisUrl,
		maxRetriesPerRequest: null,
	};
}
