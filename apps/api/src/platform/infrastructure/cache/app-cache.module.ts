// ============================================
// platform/infrastructure/cache/app-cache.module.ts — the API's one cache (ADR 072), built from `@kit/cache`
// ============================================
// The engine, store adapter, bus and health probe are the kit's; this module holds only the API's answers: its Redis
// connections (`@kit/messaging/nest`), its namespace, its key ring (`CACHE_ENCRYPTION_KEYS`) and its alert line.
//
// Design: Composition root for the cache (factory providers — DIP: every context injects `APP_CACHE`, never Redis).

import { APP_CACHE, CacheHealthIndicator, cacheInvalidationChannel, GcmCacheCipher, TieredAppCache, type AppCache } from "@kit/cache";
import { CacheInvalidationBus, ioredisCacheClient } from "@kit/cache/redis";
import { REDIS_PUBLISHER, REDIS_SUBSCRIBER } from "@kit/messaging/nest";
import { Global, Logger, Module } from "@nestjs/common";
import type Redis from "ioredis";

import { TypedConfigService } from "../../../config/typed-config.service";

/**
 * The one cache: Redis when configured, encryption when a key ring is set, every instance listening.
 *
 * **How to use:** `{ provide: APP_CACHE, useFactory: createAppCache, inject: [TypedConfigService, REDIS_PUBLISHER, CacheInvalidationBus] }`.
 * **Where to use:** this module (and tests that need the real wiring).
 * **Design:** Factory function; warns once when Redis is on but personal data must stay in-process.
 */
export function createAppCache(config: TypedConfigService, redis: Redis | null, bus: CacheInvalidationBus): AppCache {
	const keys = config.caches.encryptionKeys;
	const cache = new TieredAppCache({
		namespace: config.redisNamespace,
		client: redis === null ? null : ioredisCacheClient(redis),
		cipher: keys === null ? null : new GcmCacheCipher(keys),
		logger: new Logger("AppCache"),
	});
	if (redis !== null && keys === null) {
		new Logger("AppCache").warn("CACHE_ENCRYPTION_KEYS is not set: caches holding personal data stay in each API process and never reach Redis");
	}
	cache.listen(bus);
	return cache;
}

/**
 * The invalidation bus on the API's subscriber connection and namespace.
 *
 * **How to use:** `{ provide: CacheInvalidationBus, useFactory: createCacheInvalidationBus, inject: [TypedConfigService, REDIS_SUBSCRIBER] }`.
 * **Where to use:** this module.
 * **Design:** Factory function (Nest still calls the bus's `onModuleInit` / `onModuleDestroy`).
 */
export function createCacheInvalidationBus(config: TypedConfigService, subscriber: Redis | null): CacheInvalidationBus {
	return new CacheInvalidationBus({ subscriber, channel: cacheInvalidationChannel(config.redisNamespace), logger: new Logger("CacheInvalidationBus") });
}

/**
 * The cache's health probe at the API's alert line (`CACHE_MEMORY_ALERT_PERCENT`).
 *
 * **How to use:** `{ provide: CacheHealthIndicator, useFactory: createCacheHealthIndicator, inject: [APP_CACHE, TypedConfigService] }`.
 * **Where to use:** this module; the health module registers it as non-critical.
 * **Design:** Factory function.
 */
export function createCacheHealthIndicator(cache: AppCache, config: TypedConfigService): CacheHealthIndicator {
	return new CacheHealthIndicator(cache, config.caches.memoryAlertPercent);
}

/** Global: every context injects `APP_CACHE`. */
@Global()
@Module({
	providers: [
		{ provide: CacheInvalidationBus, inject: [TypedConfigService, REDIS_SUBSCRIBER], useFactory: createCacheInvalidationBus },
		{ provide: APP_CACHE, inject: [TypedConfigService, REDIS_PUBLISHER, CacheInvalidationBus], useFactory: createAppCache },
		{ provide: CacheHealthIndicator, inject: [APP_CACHE, TypedConfigService], useFactory: createCacheHealthIndicator },
	],
	exports: [APP_CACHE, CacheHealthIndicator],
})
export class AppCacheModule {}
