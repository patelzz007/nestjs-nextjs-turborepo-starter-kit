// ============================================
// @kit/core redis-namespace.ts - the ONE place Redis names are built
// ============================================
// Every raw Redis key and pub/sub channel the API uses goes through this
// class, so two APIs sharing one Redis (a dev API and an e2e run, two
// deployments) with different REDIS_NAMESPACE values never read each other's
// keys or hear each other's messages. BullMQ keys are namespaced separately by
// BULLMQ_PREFIX. Obtain it from `TypedConfigService.redisNamespace`.

/** Separator between the namespace and the name (Redis convention). */
const NAMESPACE_SEPARATOR = ":";

/**
 * Builds every Redis key, channel and SCAN pattern under one deployment namespace.
 *
 * **How to use:** `redis.get(config.redisNamespace.key(`auth:me:${userId}`))`.
 * **Where to use:** every raw Redis access (caches, locks, pub/sub).
 * **Design:** Value Object owning the naming rule (one place: deployments sharing a Redis never collide).
 */
export class RedisNamespace {
	/** The deployment's namespace (`REDIS_NAMESPACE`). */
	public readonly namespace: string;

	/**
	 * Wraps one namespace.
	 *
	 * **How to use:** `new RedisNamespace(config.redis.namespace)`.
	 * **Where to use:** the configuration service, once.
	 * **Design:** immutable value.
	 */
	public constructor(namespace: string) {
		this.namespace = namespace;
	}

	/**
	 * `<namespace>:<name>` — a key (e.g. `auth:me:<userId>`).
	 *
	 * **How to use:** `namespace.key("auth:me:" + userId)`.
	 * **Where to use:** every Redis key.
	 * **Design:** pure builder.
	 */
	public key(name: string): string {
		return `${this.namespace}${NAMESPACE_SEPARATOR}${name}`;
	}

	/**
	 * `<namespace>:<name>` — a pub/sub channel (e.g. `authz:invalidate`).
	 *
	 * **How to use:** `subscriber.subscribe(namespace.channel("authz:invalidate"))`.
	 * **Where to use:** every pub/sub channel.
	 * **Design:** pure builder (same rule as keys, named for intent).
	 */
	public channel(name: string): string {
		return this.key(name);
	}

	/**
	 * A SCAN `MATCH` pattern for every key under `keyPrefix` in this namespace.
	 * The namespace charset (letters, digits, `:`, `_`, `-`) holds no glob
	 * metacharacters, so only `keyPrefix` is escaped.
	 *
	 * **How to use:** `redis.scanStream({ match: namespace.scanPattern("auth:me:") })`.
	 * **Where to use:** bulk invalidation by prefix.
	 * **Design:** pure builder with glob escaping (a prefix can never widen the match).
	 */
	public scanPattern(keyPrefix: string): string {
		return `${this.key(keyPrefix.replace(/[*?[\]\\]/g, "\\$&"))}*`;
	}
}
