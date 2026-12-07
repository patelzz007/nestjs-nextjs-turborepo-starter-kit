// ============================================
// redis/cache-invalidation-bus.ts — every instance hears every invalidation
// ============================================
// Delivery is at-most-once (Redis pub/sub): a missed message leaves a local copy until its TTL, the declared safety
// net. The subscriber connection belongs to the product's Redis wiring; only this subscription is the bus's.
//
// Design: Observer source (`CacheInvalidationSource`), Adapter over a Redis subscriber; lifecycle methods named as
// NestJS calls them, so a Nest provider needs no wrapper and nothing here imports Nest.

import { CaughtValueSchema } from "@kit/core/contracts";
import type Redis from "ioredis";

import { CacheInvalidationMessageSchema, type CacheInvalidationMessage, type CacheInvalidationSource } from "../cache-invalidation";
import type { CacheLogger } from "../tiered-app-cache";

/** What {@link CacheInvalidationBus} needs. */
export interface CacheInvalidationBusOptions {
	/** The product's dedicated subscriber connection, or `null` without Redis (then the bus is silent). */
	readonly subscriber: Redis | null;
	/** `cacheInvalidationChannel(namespace)` — the same namespace the cache publishes under. */
	readonly channel: string;
	readonly logger: CacheLogger;
}

/**
 * Hears cache invalidations on Redis pub/sub and hands them to the cache.
 *
 * **How to use:** `const bus = new CacheInvalidationBus({ subscriber, channel: cacheInvalidationChannel(namespace),
 * logger }); cache.listen(bus); await bus.onModuleInit();` (a Nest provider gets the two lifecycle calls for free).
 * **Where to use:** once per process, beside the one `TieredAppCache`.
 * **Design:** Observer (handlers registered once), fails safe (a malformed message is logged and ignored).
 */
export class CacheInvalidationBus implements CacheInvalidationSource {
	private readonly _subscriber: Redis | null;
	private readonly _channel: string;
	private readonly _logger: CacheLogger;
	private readonly _handlers: ((message: CacheInvalidationMessage) => void)[] = [];
	/** The subscriber while this bus is subscribed on it; null before init and after destroy. */
	private _subscribed: Redis | null = null;

	/**
	 * **How to use:** `new CacheInvalidationBus({ subscriber, channel, logger })`.
	 * **Where to use:** the product's cache wiring, once per process.
	 * **Design:** constructor injection; subscribes only in {@link onModuleInit}.
	 */
	public constructor(options: CacheInvalidationBusOptions) {
		this._subscriber = options.subscriber;
		this._channel = options.channel;
		this._logger = options.logger;
	}

	/**
	 * Registers a handler for every valid message.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** `TieredAppCache.listen(bus)`.
	 * **Design:** Observer registration.
	 */
	public onMessage(handler: (message: CacheInvalidationMessage) => void): void {
		this._handlers.push(handler);
	}

	/**
	 * Subscribes before serving traffic: an instance that cannot hear invalidations would serve stale values.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** called by Nest at module init (or by hand outside Nest).
	 * **Design:** lifecycle hook by name.
	 */
	public async onModuleInit(): Promise<void> {
		if (this._subscriber === null) {
			return;
		}
		const subscriber = this._subscriber;
		if (subscriber.status === "wait") {
			await subscriber.connect();
		}
		subscriber.on("message", (channel: string, payload: string): void => {
			if (channel === this._channel) {
				this.deliver(payload);
			}
		});
		await subscriber.subscribe(this._channel);
		this._subscribed = subscriber;
	}

	/**
	 * Unsubscribes (the connection itself belongs to the product).
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** called by Nest at module destroy.
	 * **Design:** lifecycle hook by name; idempotent.
	 */
	public async onModuleDestroy(): Promise<void> {
		if (this._subscribed === null) {
			return;
		}
		await this._subscribed.unsubscribe(this._channel);
		this._subscribed = null;
	}

	/**
	 * Applies one raw message; a malformed one is logged and ignored.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** the subscription above; tests that simulate a message.
	 * **Design:** the wire is a trust boundary — parsed with the message schema.
	 */
	public deliver(payload: string): void {
		try {
			const message = CacheInvalidationMessageSchema.parse(JSON.parse(payload));
			for (const handler of this._handlers) {
				handler(message);
			}
		} catch (error) {
			this._logger.warn("cache.invalidation_message_ignored: not a cache invalidation", CaughtValueSchema.safeParse(error).data);
		}
	}
}
