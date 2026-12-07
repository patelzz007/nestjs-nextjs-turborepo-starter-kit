import { RedisNamespace } from "@kit/core";
import type { CaughtValue } from "@kit/core/contracts";
import { describe, expect, it, vi, type Mock } from "vitest";
import { z } from "zod";

import { GcmCacheCipher } from "../cache-cipher";
import { cacheIndexKey, cacheInvalidationChannel, cacheLeaseKey, cacheValueKey } from "../cache-keys";
import { defineCache, PLATFORM_SCOPE, tenantScope, userScope, type CacheDefinition } from "../cache.port";
import type { CacheTier } from "../contracts";
import { CacheInvalidationBus } from "../redis/cache-invalidation-bus";
import { InMemoryCacheStore } from "../testing/in-memory-cache-store";
import { CACHE_CIRCUIT_FAILURE_THRESHOLD, CACHE_CIRCUIT_OPEN_MS, CACHE_LEASE_POLL_MS, TieredAppCache } from "../tiered-app-cache";

const TTL_MS = 1_000;
const STALE_MS = 500;
const MAX_ENTRIES = 100;
const NAMESPACE = new RedisNamespace("test");
const KEYS_V1 = { 1: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=" };
const KEYS_V2 = { ...KEYS_V1, 2: "AgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgI=" };

const SettingsSchema = z.object({ tenantId: z.string(), currency: z.string() });
type Settings = z.output<typeof SettingsSchema>;

/** A clock the test moves by hand. */
class ManualClock {
	public nowMs = 1_000_000;

	public readonly now = (): number => this.nowMs;

	public advance(milliseconds: number): void {
		this.nowMs += milliseconds;
	}
}

let cacheCounter = 0;

function settingsCache(
	tier: CacheTier,
	overrides: { readonly containsPersonalData?: boolean; readonly sharedMaxKeys?: number; readonly leaseMs?: number } = {},
): CacheDefinition<Settings, "tenant"> {
	cacheCounter += 1;
	return defineCache({
		name: `test.settings-${String(cacheCounter)}`,
		version: 1,
		schema: SettingsSchema,
		scope: "tenant",
		tier,
		ttlMs: TTL_MS,
		staleMs: STALE_MS,
		containsPersonalData: overrides.containsPersonalData ?? false,
		localMaxEntries: MAX_ENTRIES,
		sharedMaxKeys: overrides.sharedMaxKeys ?? MAX_ENTRIES,
		...(overrides.leaseMs === undefined ? {} : { leaseMs: overrides.leaseMs }),
		tags: (value: Settings): readonly string[] => [`currency:${value.currency}`],
	});
}

/** A logger that records each warning. */
interface RecordingLogger {
	readonly warn: Mock<(message: string, error?: CaughtValue) => void>;
}

function silentLogger(): RecordingLogger {
	return { warn: vi.fn<(message: string, error?: CaughtValue) => void>() };
}

interface Instance {
	readonly cache: TieredAppCache;
	readonly logger: RecordingLogger;
}

/** One API instance on the shared store, hearing the others' invalidations. */
function instance(store: InMemoryCacheStore | null, clock: ManualClock, keys: Readonly<Record<number, string>> | null = null): Instance {
	const logger = silentLogger();
	const cache = new TieredAppCache({
		namespace: NAMESPACE,
		client: store === null ? null : store.client(),
		cipher: keys === null ? null : new GcmCacheCipher(keys),
		logger,
		now: clock.now,
		// Advances the test clock, and yields a macrotask so another "instance" can act meanwhile.
		sleep: async (milliseconds: number): Promise<void> => {
			clock.advance(milliseconds);
			await new Promise<void>((resolve): void => {
				setImmediate(resolve);
			});
		},
	});
	// The real bus, fed by the shared store as a Redis subscriber would feed it.
	const bus = new CacheInvalidationBus({ subscriber: null, channel: cacheInvalidationChannel(NAMESPACE), logger });
	cache.listen(bus);
	store?.subscribe((channel: string, payload: string): void => {
		if (channel === cacheInvalidationChannel(NAMESPACE)) {
			bus.deliver(payload);
		}
	});
	return { cache, logger };
}

function loader(value: Settings): { readonly load: () => Promise<Settings>; readonly calls: () => number } {
	let calls = 0;
	return {
		load: (): Promise<Settings> => {
			calls += 1;
			return Promise.resolve(value);
		},
		calls: (): number => calls,
	};
}

const ACME: Settings = { tenantId: "tenant-acme", currency: "MYR" };

describe("TieredAppCache — local tier", () => {
	it("loads once, then answers from memory until the value goes stale", async () => {
		const clock = new ManualClock();
		const { cache } = instance(null, clock);
		const definition = settingsCache("local");
		const source = loader(ACME);

		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toEqual(ACME);
		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toEqual(ACME);
		expect(source.calls()).toBe(1);
		expect(definition.counters).toMatchObject({ hits: 1, misses: 1, loads: 1 });
	});

	it("serves a stale value at once while one refresh runs, and loads again once past stale", async () => {
		const clock = new ManualClock();
		const { cache } = instance(null, clock);
		const definition = settingsCache("local");
		const source = loader(ACME);
		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load);

		clock.advance(TTL_MS);
		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toEqual(ACME);
		expect(definition.counters.staleServed).toBe(1);
		await vi.waitFor((): void => {
			expect(source.calls()).toBe(2);
			expect(definition.inFlight.size).toBe(0);
		});

		clock.advance(TTL_MS + STALE_MS);
		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load);
		expect(source.calls()).toBe(3);
	});

	it("shares one load between concurrent misses (single flight)", async () => {
		const { cache } = instance(null, new ManualClock());
		const definition = settingsCache("local");
		const source = loader(ACME);

		await Promise.all([1, 2, 3].map((): Promise<Settings> => cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)));
		expect(source.calls()).toBe(1);
	});

	it("serves the stale value when the loader fails, and throws when there is none", async () => {
		const clock = new ManualClock();
		const { cache } = instance(null, clock);
		const definition = settingsCache("local");
		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		const failing = (): Promise<Settings> => Promise.reject(new Error("database down"));

		clock.advance(TTL_MS);
		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", failing)).toEqual(ACME);
		await expect(cache.getOrLoad(definition, tenantScope("tenant-other"), "settings", failing)).rejects.toThrow("database down");
		await vi.waitFor((): void => {
			expect(definition.counters.loadFailures).toBe(2);
		});
	});

	it("keeps tenants apart: one tenant's key never answers another", async () => {
		const { cache } = instance(null, new ManualClock());
		const definition = settingsCache("local");
		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		const other: Settings = { tenantId: "tenant-beta", currency: "SGD" };

		expect(await cache.getOrLoad(definition, tenantScope("tenant-beta"), "settings", loader(other).load)).toEqual(other);
	});

	it("does not keep a value whose load began before an invalidation", async () => {
		const { cache } = instance(null, new ManualClock());
		const definition = settingsCache("local");
		let release: (value: Settings) => void = (): void => undefined;
		let started = false;
		const rowRead = new Promise<Settings>((resolve): void => {
			release = resolve;
		});
		const slow = (): Promise<Settings> => {
			started = true;
			return rowRead;
		};

		const pending = cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", slow);
		// The load has begun (it read the old row) when the change commits and invalidates.
		await vi.waitFor((): void => {
			expect(started).toBe(true);
		});
		await cache.invalidate(definition, tenantScope("tenant-acme"), "settings");
		release(ACME);
		expect(await pending).toEqual(ACME);
		expect(await cache.peek(definition, tenantScope("tenant-acme"), "settings")).toBeNull();
	});

	it("refuses two different caches declared with one name", () => {
		const { cache } = instance(null, new ManualClock());
		const first = settingsCache("local");
		const twin = defineCache({
			name: first.name,
			version: 1,
			schema: SettingsSchema,
			scope: "platform",
			tier: "local",
			ttlMs: TTL_MS,
			staleMs: 0,
			containsPersonalData: false,
			localMaxEntries: 1,
			sharedMaxKeys: 1,
		});
		cache.register(first);
		expect(() => {
			cache.register(twin);
		}).toThrow(`Two caches are declared with the name "${first.name}"`);
	});
});

describe("TieredAppCache — shared and two-tier across instances", () => {
	it("lets a second instance answer from Redis without loading", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("two-tier");
		const first = instance(store, clock);
		const second = instance(store, clock);
		const source = loader(ACME);

		await first.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load);
		expect(await second.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toEqual(ACME);
		expect(source.calls()).toBe(1);
	});

	it("drops a value from Redis and from every instance's memory on invalidate", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("two-tier");
		const first = instance(store, clock);
		const second = instance(store, clock);
		await first.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		await second.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);

		await first.cache.invalidate(definition, tenantScope("tenant-acme"), "settings");

		expect(store.values.size).toBe(0);
		expect(await second.cache.peek(definition, tenantScope("tenant-acme"), "settings")).toBeNull();
	});

	it("drops every value filed under a tag, and a whole tenant across caches", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("two-tier");
		const { cache } = instance(store, clock);
		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		await cache.getOrLoad(definition, tenantScope("tenant-beta"), "settings", loader({ tenantId: "tenant-beta", currency: "MYR" }).load);
		await cache.getOrLoad(definition, tenantScope("tenant-gamma"), "settings", loader({ tenantId: "tenant-gamma", currency: "SGD" }).load);

		await cache.invalidateTag(definition, "currency:MYR");
		expect(await cache.peek(definition, tenantScope("tenant-acme"), "settings")).toBeNull();
		expect(await cache.peek(definition, tenantScope("tenant-beta"), "settings")).toBeNull();
		expect(await cache.peek(definition, tenantScope("tenant-gamma"), "settings")).not.toBeNull();

		await cache.flushTenant("tenant-gamma");
		expect(await cache.peek(definition, tenantScope("tenant-gamma"), "settings")).toBeNull();
	});

	it("flushes one cache everywhere by name", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("two-tier");
		const first = instance(store, clock);
		const second = instance(store, clock);
		second.cache.register(definition);
		await first.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);

		await second.cache.flushNamespace(definition.name);
		expect(store.values.size).toBe(0);
		expect(definition.localSize()).toBe(0);
		await expect(second.cache.flushNamespace("test.unknown")).rejects.toThrow('No cache is declared with the name "test.unknown"');
	});

	it("stores within the key budget and counts a refused write", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared", { sharedMaxKeys: 1 });
		const { cache } = instance(store, clock);

		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		await cache.getOrLoad(definition, tenantScope("tenant-beta"), "settings", loader({ tenantId: "tenant-beta", currency: "SGD" }).load);
		expect(store.values.size).toBe(1);
		expect(definition.counters.refusedWrites).toBe(1);
		expect((await cache.stats()).find((stats): boolean => stats.name === definition.name)).toMatchObject({ sharedKeys: 1, sharedMaxKeys: 1 });
	});

	it("treats a stored value that fails its schema as a miss", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared");
		const first = instance(store, clock);
		await first.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		for (const [key, stored] of store.values) {
			store.values.set(key, { ...stored, payload: stored.payload.replace('"MYR"', "42") });
		}
		const source = loader(ACME);

		expect(await instance(store, clock).cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toEqual(ACME);
		expect(source.calls()).toBe(1);
	});

	it("waits for the lease holder's value instead of loading a second time", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared", { leaseMs: TTL_MS });
		const parts = { name: definition.name, version: definition.version, keyVersion: null };
		const valueKey = cacheValueKey(NAMESPACE, parts, tenantScope("tenant-acme"), "settings");
		// Another instance holds the lease and stores its value while this one waits.
		const other = store.client();
		await other.takeLease(cacheLeaseKey(valueKey), TTL_MS);
		const lifetimeMs = TTL_MS + STALE_MS;
		await other.write(
			valueKey,
			cacheIndexKey(NAMESPACE, parts),
			[],
			JSON.stringify({ value: ACME, storedAt: clock.nowMs, freshUntil: clock.nowMs, staleUntil: clock.nowMs }),
			lifetimeMs,
			MAX_ENTRIES,
		);
		const waiter = instance(store, clock);
		const source = loader({ tenantId: "tenant-acme", currency: "LOADED" });
		// What the waiter first reads is already past its freshness; the holder's fresh value lands next.
		const fresh = JSON.stringify({ value: ACME, storedAt: clock.nowMs, freshUntil: clock.nowMs + lifetimeMs, staleUntil: clock.nowMs + lifetimeMs });
		store.values.delete(valueKey);
		setImmediate((): void => {
			void other.write(valueKey, cacheIndexKey(NAMESPACE, parts), [], fresh, lifetimeMs, MAX_ENTRIES);
		});

		expect(await waiter.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toEqual(ACME);
		expect(source.calls()).toBe(0);
	});
});

describe("TieredAppCache — personal data", () => {
	const PersonSchema = z.object({ email: z.string() });

	function personCache(): CacheDefinition<z.output<typeof PersonSchema>, "user"> {
		cacheCounter += 1;
		return defineCache({
			name: `test.person-${String(cacheCounter)}`,
			version: 1,
			schema: PersonSchema,
			scope: "user",
			tier: "shared",
			ttlMs: TTL_MS,
			staleMs: 0,
			containsPersonalData: true,
			localMaxEntries: MAX_ENTRIES,
			sharedMaxKeys: MAX_ENTRIES,
		});
	}

	it("stores personal data encrypted in Redis and reads it back on another instance", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = personCache();
		await instance(store, clock, KEYS_V1).cache.getOrLoad(definition, userScope("user-1"), "me", () => Promise.resolve({ email: "jane@example.com" }));

		const [stored] = [...store.values.values()];
		expect(stored?.payload).not.toContain("jane@example.com");
		expect(await instance(store, clock, KEYS_V1).cache.getOrLoad(definition, userScope("user-1"), "me", () => Promise.resolve({ email: "loaded@example.com" }))).toEqual({
			email: "jane@example.com",
		});
	});

	it("puts the key version in the key, so a rotation turns old entries into misses", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = personCache();
		await instance(store, clock, KEYS_V1).cache.getOrLoad(definition, userScope("user-1"), "me", () => Promise.resolve({ email: "old@example.com" }));

		const rotated = await instance(store, clock, KEYS_V2).cache.getOrLoad(definition, userScope("user-1"), "me", () => Promise.resolve({ email: "new@example.com" }));
		expect(rotated).toEqual({ email: "new@example.com" });
		expect([...store.values.keys()].some((key: string): boolean => key.includes(":k2:"))).toBe(true);
	});

	it("never writes personal data to Redis without a key ring", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = personCache();
		await instance(store, clock, null).cache.getOrLoad(definition, userScope("user-1"), "me", () => Promise.resolve({ email: "jane@example.com" }));

		expect(store.values.size).toBe(0);
	});
});

describe("TieredAppCache — Redis failures", () => {
	it("opens the circuit after repeated failures, answers from the loader, and closes it again", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared");
		const { cache } = instance(store, clock);
		store.failing = true;
		const source = loader(ACME);

		for (let attempt = 0; attempt < CACHE_CIRCUIT_FAILURE_THRESHOLD; attempt += 1) {
			expect(await cache.getOrLoad(definition, PLATFORM_SCOPE_FOR_TENANT, `k${String(attempt)}`, source.load)).toEqual(ACME);
		}
		expect(cache.isCircuitOpen()).toBe(true);
		const callsWhileOpen = store.calls;
		await cache.getOrLoad(definition, PLATFORM_SCOPE_FOR_TENANT, "open", source.load);
		expect(store.calls).toBe(callsWhileOpen);

		store.failing = false;
		clock.advance(CACHE_CIRCUIT_OPEN_MS);
		expect(cache.isCircuitOpen()).toBe(false);
		expect(await cache.memory()).toMatchObject({ policy: "noeviction" });
	});
});

describe("TieredAppCache — edges", () => {
	const BETA: Settings = { tenantId: "tenant-beta", currency: "SGD" };

	function uniqueName(prefix: string): string {
		cacheCounter += 1;
		return `${prefix}-${String(cacheCounter)}`;
	}

	function warnings(logger: RecordingLogger): readonly string[] {
		return logger.warn.mock.calls.map(([message]): string => message);
	}

	it("keeps a value set directly, and lists every cache's stats in name order, an encrypted one marked so", async () => {
		const clock = new ManualClock();
		const { cache } = instance(new InMemoryCacheStore(clock.now), clock, KEYS_V1);
		const settings = settingsCache("local");
		const people = defineCache({
			name: `a.${uniqueName("people")}`,
			version: 1,
			schema: z.object({ email: z.string() }),
			scope: "platform",
			tier: "shared",
			ttlMs: TTL_MS,
			staleMs: 0,
			containsPersonalData: true,
			localMaxEntries: MAX_ENTRIES,
			sharedMaxKeys: MAX_ENTRIES,
		});

		await cache.set(settings, tenantScope("tenant-acme"), "settings", ACME);
		cache.register(people);

		expect(await cache.peek(settings, tenantScope("tenant-acme"), "settings")).toStrictEqual(ACME);
		const stats = await cache.stats();
		expect(stats.map((each) => each.name)).toStrictEqual([people.name, settings.name]);
		expect(stats.map((each) => each.encrypted)).toStrictEqual([true, false]);
	});

	it("applies another instance's tag invalidation to its memory, and ignores one for a cache it never declared", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("two-tier");
		const first = instance(store, clock);
		const second = instance(store, clock);
		await second.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);

		await first.cache.invalidateTag(definition, "currency:MYR");
		second.cache.applyLocally({ origin: "elsewhere", name: "test.never-declared", all: true });
		// Redis no longer answers, so what is left can only come from the second instance's memory.
		store.failing = true;

		expect(await second.cache.peek(definition, tenantScope("tenant-acme"), "settings")).toBeNull();
	});

	it("answers from its own memory what a two-tier read brought from Redis, once Redis is gone", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("two-tier");
		await instance(store, clock).cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		// Instances in one test share the definition's memory: empty it, as another process's would be.
		definition.clearLocal();
		const reader = instance(store, clock);
		const source = loader(BETA);

		expect(await reader.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toStrictEqual(ACME);
		store.failing = true;
		expect(await reader.cache.peek(definition, tenantScope("tenant-acme"), "settings")).toStrictEqual(ACME);
		expect(source.calls()).toBe(0);
	});

	it("treats a Redis entry that is not even JSON as a miss, and says so", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared");
		await instance(store, clock).cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		for (const [key, stored] of store.values) {
			store.values.set(key, { ...stored, payload: "not json" });
		}
		const reader = instance(store, clock);
		const source = loader(ACME);

		expect(await reader.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toStrictEqual(ACME);
		expect(source.calls()).toBe(1);
		expect(warnings(reader.logger)).toContain(`cache.unreadable_entry cache=${definition.name}: treated as a miss`);
	});

	it("loads under a lease it took itself and gives the lease back", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared", { leaseMs: TTL_MS });
		const valueKey = cacheValueKey(NAMESPACE, { name: definition.name, version: definition.version, keyVersion: null }, tenantScope("tenant-acme"), "settings");

		await instance(store, clock).cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);

		await expect(store.client().takeLease(cacheLeaseKey(valueKey), TTL_MS)).resolves.toBe(true);
	});

	it("loads after all when what arrived under another instance's lease cannot be read", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const definition = settingsCache("shared", { leaseMs: TTL_MS });
		const parts = { name: definition.name, version: definition.version, keyVersion: null };
		const valueKey = cacheValueKey(NAMESPACE, parts, tenantScope("tenant-acme"), "settings");
		const other = store.client();
		await other.takeLease(cacheLeaseKey(valueKey), TTL_MS);
		await other.write(valueKey, cacheIndexKey(NAMESPACE, parts), [], "garbage", TTL_MS, MAX_ENTRIES);
		const waiter = instance(store, clock);
		const source = loader(ACME);

		expect(await waiter.cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toStrictEqual(ACME);
		expect(source.calls()).toBe(1);
	});

	it("gives up waiting on a lease whose holder never stores a value, on the real clock, and loads itself", async () => {
		const store = new InMemoryCacheStore(Date.now);
		const leaseMs = 2 * CACHE_LEASE_POLL_MS;
		const definition = settingsCache("shared", { leaseMs });
		const valueKey = cacheValueKey(NAMESPACE, { name: definition.name, version: definition.version, keyVersion: null }, tenantScope("tenant-acme"), "settings");
		await store.client().takeLease(cacheLeaseKey(valueKey), leaseMs);
		const cache = new TieredAppCache({ namespace: NAMESPACE, client: store.client(), cipher: null, logger: silentLogger() });
		const source = loader(ACME);

		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", source.load)).toStrictEqual(ACME);
		expect(source.calls()).toBe(1);
	});

	it("runs one background refresh per stale key, and logs a refresh that could not keep its value", async () => {
		const clock = new ManualClock();
		const { cache, logger } = instance(null, clock);
		const definition = defineCache({
			name: uniqueName("test.refresh"),
			version: 1,
			schema: SettingsSchema,
			scope: "tenant",
			tier: "local",
			ttlMs: TTL_MS,
			staleMs: STALE_MS,
			containsPersonalData: false,
			localMaxEntries: MAX_ENTRIES,
			sharedMaxKeys: MAX_ENTRIES,
			tags: (value: Settings): readonly string[] => {
				if (value.currency === "BAD") {
					throw new Error("no tag for this currency");
				}
				return [];
			},
		});
		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		clock.advance(TTL_MS);
		let finish: (value: Settings) => void = (): void => undefined;
		let refreshes = 0;
		const slowRefresh = (): Promise<Settings> => {
			refreshes += 1;
			return new Promise<Settings>((resolve): void => {
				finish = resolve;
			});
		};

		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", slowRefresh)).toStrictEqual(ACME);
		expect(await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", slowRefresh)).toStrictEqual(ACME);
		finish({ tenantId: "tenant-acme", currency: "BAD" });

		await vi.waitFor((): void => {
			expect(warnings(logger)).toContain(`cache.refresh_failed cache=${definition.name}`);
		});
		expect(refreshes).toBe(1);
	});

	it("bounds its local tag index to the keys it still holds, judged by its own clock", async () => {
		// The cache's clock runs far behind the real one: an entry it still holds is long expired by wall-clock time.
		const { cache } = instance(null, new ManualClock());
		const definition = defineCache({
			name: uniqueName("test.small"),
			version: 1,
			schema: SettingsSchema,
			scope: "tenant",
			tier: "local",
			ttlMs: TTL_MS,
			staleMs: 0,
			containsPersonalData: false,
			localMaxEntries: 1,
			sharedMaxKeys: 1,
			tags: (value: Settings): readonly string[] => [`currency:${value.currency}`, "currency:any"],
		});

		await cache.getOrLoad(definition, tenantScope("tenant-acme"), "settings", loader(ACME).load);
		await cache.getOrLoad(definition, tenantScope("tenant-beta"), "settings", loader(BETA).load);
		await cache.invalidateTag(definition, "currency:MYR");
		expect(await cache.peek(definition, tenantScope("tenant-beta"), "settings")).toStrictEqual(BETA);

		// The pruning kept the held key under its tags, so its tag still reaches it.
		await cache.invalidateTag(definition, "currency:SGD");
		expect(await cache.peek(definition, tenantScope("tenant-beta"), "settings")).toBeNull();
	});

	it("files nothing for a value without tags, in a cache that is not per tenant", async () => {
		const { cache } = instance(null, new ManualClock());
		const definition = defineCache({
			name: uniqueName("test.flags"),
			version: 1,
			schema: z.boolean(),
			scope: "platform",
			tier: "local",
			ttlMs: TTL_MS,
			staleMs: 0,
			containsPersonalData: false,
			localMaxEntries: MAX_ENTRIES,
			sharedMaxKeys: MAX_ENTRIES,
		});

		expect(await cache.getOrLoad(definition, PLATFORM_SCOPE, "maintenance", (): Promise<boolean> => Promise.resolve(true))).toBe(true);
		await cache.invalidateTag(definition, "anything");
		await cache.flushTenant("tenant-acme");
		expect(await cache.peek(definition, PLATFORM_SCOPE, "maintenance")).toBe(true);

		await cache.flushNamespace(definition.name);
		expect(await cache.peek(definition, PLATFORM_SCOPE, "maintenance")).toBeNull();
	});
});

/** A tenant scope for the failure tests (any tenant: the cache is tenant-scoped). */
const PLATFORM_SCOPE_FOR_TENANT = tenantScope("tenant-acme");

describe("cache scopes", () => {
	it("offers one platform scope", () => {
		expect(PLATFORM_SCOPE).toEqual({ scope: "platform" });
	});
});

describe("CacheInvalidationBus", () => {
	it("ignores a message that is not a cache invalidation", () => {
		const logger = silentLogger();
		const bus = new CacheInvalidationBus({ subscriber: null, channel: cacheInvalidationChannel(NAMESPACE), logger });
		const handler = vi.fn();
		bus.onMessage(handler);

		bus.deliver("not json");
		bus.deliver(JSON.stringify({ name: "x" }));
		expect(handler).not.toHaveBeenCalled();
		expect(logger.warn).toHaveBeenCalledTimes(2);
		bus.deliver(JSON.stringify({ origin: "other", name: "x", all: true }));
		expect(handler).toHaveBeenCalledWith({ origin: "other", name: "x", all: true });
	});
});

describe("the store's other channels", () => {
	it("hands the bus only messages on the cache's own channel", async () => {
		const clock = new ManualClock();
		const store = new InMemoryCacheStore(clock.now);
		const first = instance(store, clock);
		const settings = settingsCache("local");
		await first.cache.set(settings, tenantScope("t-1"), "s", { tenantId: "t-1", currency: "MYR" });

		await store.client().publish("someone-else", JSON.stringify({ origin: "other", name: settings.name, all: true }));

		await expect(first.cache.peek(settings, tenantScope("t-1"), "s")).resolves.toEqual({ tenantId: "t-1", currency: "MYR" });
	});
});

describe("GcmCacheCipher without a key", () => {
	it("refuses an empty key ring at construction", () => {
		expect(() => new GcmCacheCipher({})).toThrow("The cache key ring has no key for its highest version");
	});
});
