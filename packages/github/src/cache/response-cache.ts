// ============================================
// response-cache.ts - Fresh, single-flight, stale-on-failure GitHub answers
// ============================================
// Every signed-in person sees the same repositories, so one GitHub read can
// answer everyone for `freshMs`. Three rules:
//
// 1. Fresh: an answer younger than `freshMs` is served without asking GitHub.
// 2. Single flight: concurrent misses for one key share ONE GitHub request.
// 3. Stale on failure: when GitHub is down, slow or rate-limiting, an answer
//    up to `staleFallbackMs` past its freshness is served instead of an error.
//
// Per API instance, in memory (`BoundedTtlCache`): a lost cache only costs one
// GitHub read, and each instance is bounded to one read per key per `freshMs` —
// far below GitHub's 5,000/hour. Answers that change (pull requests) are
// dropped with `invalidate` when a write or a webhook says they did.
//
// The product supplies three small ports: its clock, which of its errors mean
// "GitHub is having a bad moment" (only those may be answered from a stale
// copy — a missing repository must never be), and where warnings go.

import { BoundedTtlCache } from "@kit/core";

/** How long answers live and how many one cache keeps. */
export interface GithubResponseCacheOptions {
	/** How long an answer is served without asking GitHub. */
	readonly freshMs: number;
	/** How long after that it may still stand in for a failed read. */
	readonly staleFallbackMs: number;
	/** The most keys one cache holds; the oldest is evicted past it. */
	readonly maxEntries: number;
}

/** The source of "now" — a port, so tests pin it. */
export interface GithubCacheClock {
	/**
	 * The current time in epoch milliseconds.
	 *
	 * **Design:** port method (dependency inversion): the cache never reads the wall clock itself.
	 */
	nowEpochMs(): number;
}

/** Where the cache reports that it served a stale answer. A NestJS `Logger` fits. */
export interface GithubCacheLog {
	/**
	 * Records one warning line.
	 *
	 * **Design:** port method (interface segregation): the cache only ever warns.
	 */
	warn(message: string): void;
}

/** What the product hands every {@link GithubResponseCache}. */
export interface GithubResponseCacheDependencies {
	readonly clock: GithubCacheClock;
	readonly log: GithubCacheLog;
	/**
	 * Whether `error` is a passing GitHub failure (unreachable, rate-limited, an unreadable answer) that a stale
	 * copy may stand in for. Anything else — a missing repository, a rejected token — is the caller's to see.
	 *
	 * **Design:** strategy (open/closed): the product's error classes stay the product's; the cache only asks.
	 */
	isTransientFailure(error: Error): boolean;
}

/** An answer and when it was stored. */
interface CachedAnswer<V> {
	readonly value: V;
	readonly storedAtEpochMs: number;
}

/**
 * One cache of GitHub answers of type `V`, keyed by a product-chosen string.
 *
 * **Design:** a generic value object around the read path (single responsibility: when to ask GitHub), with the
 * clock, the log and the transient-failure test injected (dependency inversion).
 *
 * **How to use:** `const details = new GithubResponseCache<Detail>({ freshMs, staleFallbackMs, maxEntries }, deps);`
 * then `details.read(key, () => client.loadDetail(...))`, and `details.invalidate((key) => key.startsWith(prefix))`
 * when a write or a webhook says the answer changed.
 *
 * **Where to use:** in the product's GitHub adapters, one instance per kind of answer, wrapping each client read.
 */
export class GithubResponseCache<V> {
	private readonly _options: GithubResponseCacheOptions;
	private readonly _dependencies: GithubResponseCacheDependencies;
	private readonly _answers: BoundedTtlCache<string, CachedAnswer<V>>;
	private readonly _inFlight: Map<string, Promise<V>> = new Map<string, Promise<V>>();
	/** Bumped by every {@link invalidate}: a read that began before one is answered but not kept. */
	private _invalidationEpoch = 0;

	/**
	 * Builds an empty cache.
	 *
	 * **Design:** constructor injection of the three ports; the bounded store evicts the oldest key when full.
	 *
	 * **How to use:** pass the options and the product's dependencies; share one dependencies object across caches.
	 *
	 * **Where to use:** in an adapter's constructor, once per kind of answer.
	 */
	public constructor(options: GithubResponseCacheOptions, dependencies: GithubResponseCacheDependencies) {
		this._options = options;
		this._dependencies = dependencies;
		this._answers = new BoundedTtlCache<string, CachedAnswer<V>>({ maxEntries: options.maxEntries, capacityPolicy: "evict-oldest" });
	}

	/**
	 * The answer for `key`: fresh from memory, a load already on its way, or a new `load` (then kept for everyone).
	 *
	 * **Design:** single-flight read-through: concurrent misses share one promise.
	 *
	 * **How to use:** `await cache.read(\`${owner}/${repo}:summary\`, () => client.summary(owner, repo))`.
	 *
	 * **Where to use:** around every GitHub read whose answer is the same for everyone who may see it.
	 */
	public read(key: string, load: () => Promise<V>): Promise<V> {
		const now = this._dependencies.clock.nowEpochMs();
		const cached = this._answers.get(key, now);
		if (cached !== null && now - cached.storedAtEpochMs < this._options.freshMs) {
			return Promise.resolve(cached.value);
		}
		const pending = this._inFlight.get(key);
		if (pending !== undefined) {
			return pending;
		}
		const request: Promise<V> = this.refresh(key, cached, load).finally((): void => {
			// An invalidation may have replaced this read with a newer one — leave that one in place.
			if (this._inFlight.get(key) === request) {
				this._inFlight.delete(key);
			}
		});
		this._inFlight.set(key, request);
		return request;
	}

	/**
	 * Drops every answer whose key matches `matches` — the next read asks GitHub again. A read already on its way to
	 * GitHub still answers its caller but is not kept (it may predate the change), and the next caller starts a new one.
	 *
	 * **Design:** epoch-based invalidation, so a slow read can never put back an answer older than the change.
	 *
	 * **How to use:** `cache.invalidate((key) => key.startsWith(\`${owner}/${repo}#${number}:\`))`.
	 *
	 * **Where to use:** after the product's own write to GitHub, and when a webhook announces a change.
	 */
	public invalidate(matches: (key: string) => boolean): void {
		this._invalidationEpoch += 1;
		this._answers.deleteWhere(matches);
		for (const key of [...this._inFlight.keys()].filter(matches)) {
			this._inFlight.delete(key);
		}
	}

	/**
	 * Loads `key`, keeps the answer unless an invalidation happened meanwhile, and stands a stale copy in for a
	 * transient failure.
	 *
	 * **Design:** template step of {@link read}; the transient test is the product's strategy.
	 */
	private async refresh(key: string, cached: CachedAnswer<V> | null, load: () => Promise<V>): Promise<V> {
		const epochAtStart = this._invalidationEpoch;
		let value: V;
		try {
			value = await load();
		} catch (error: unknown) {
			if (cached !== null && error instanceof Error && this._dependencies.isTransientFailure(error)) {
				const ageMs = this._dependencies.clock.nowEpochMs() - cached.storedAtEpochMs;
				this._dependencies.log.warn(`Serving the cached GitHub answer for ${key} (stored ${String(ageMs)} ms ago): ${error.message}`);
				return cached.value;
			}
			throw error;
		}
		if (epochAtStart === this._invalidationEpoch) {
			const now = this._dependencies.clock.nowEpochMs();
			this._answers.set(key, { value, storedAtEpochMs: now }, this._options.freshMs + this._options.staleFallbackMs, now);
		}
		return value;
	}
}
