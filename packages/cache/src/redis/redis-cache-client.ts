// ============================================
// redis/redis-cache-client.ts — the cache's shared store on ioredis
// ============================================
// Design: Adapter (ioredis → the `CacheStoreClient` port); every reply is parsed, never trusted; scripts run by SHA
// and fall back to their source when Redis evicted them.

import { CaughtValueSchema, caughtValueMessage, type CaughtValue } from "@kit/core/contracts";
import type Redis from "ioredis";
import { z } from "zod";

import type { CacheStoreClient, RedisMemoryInfo } from "../cache-store";
import { CACHE_DROP_ALL_SCRIPT, CACHE_DROP_TAG_SCRIPT, CACHE_WRITE_SCRIPT, type CacheScript } from "./cache-scripts";

const NumberReplySchema = z.number();
const KeysReplySchema = z.array(z.string());
/** What any of the scripts can answer. */
const ScriptReplySchema = z.union([z.number(), z.string(), z.array(z.string())]);
const MemoryLinePattern = /^(?<field>used_memory|maxmemory|maxmemory_policy):(?<value>\S+)$/;
/** The groups of a line {@link MemoryLinePattern} matched (absent for every other `INFO memory` line). */
const MemoryLineGroupsSchema = z.object({ field: z.string(), value: z.string() });

/**
 * Redis evicted (or never loaded) the script: run it from source, which also caches it again.
 *
 * **Design:** Pure predicate over the caught value.
 */
function isNoScriptError(error: CaughtValue): boolean {
	return caughtValueMessage(error).startsWith("NOSCRIPT");
}

/**
 * The fields `INFO memory` reports, as the cache reads them.
 *
 * **Design:** Parser (named groups, validated).
 */
function parseMemoryInfo(info: string): RedisMemoryInfo {
	const fields = new Map<string, string>();
	for (const line of info.split(/\r?\n/)) {
		const groups = MemoryLineGroupsSchema.safeParse(MemoryLinePattern.exec(line)?.groups);
		if (groups.success) {
			fields.set(groups.data.field, groups.data.value);
		}
	}
	const maxBytes = Number(fields.get("maxmemory") ?? "0");
	return { usedBytes: Number(fields.get("used_memory") ?? "0"), maxBytes: maxBytes > 0 ? maxBytes : null, policy: fields.get("maxmemory_policy") ?? "unknown" };
}

/**
 * A shared ioredis client as a {@link CacheStoreClient}.
 *
 * **How to use:** `new TieredAppCache({ namespace, client: ioredisCacheClient(redis), cipher, logger })`.
 * **Where to use:** the product's cache factory, over its one publisher connection (never the subscriber).
 * **Design:** Adapter (object literal over the port — no state of its own).
 */
export function ioredisCacheClient(redis: Redis): CacheStoreClient {
	const run = async (script: CacheScript, keys: readonly string[], args: readonly (string | number)[]): Promise<string | number | string[]> => {
		try {
			return ScriptReplySchema.parse(await redis.evalsha(script.sha, keys.length, ...keys, ...args));
		} catch (error) {
			if (isNoScriptError(CaughtValueSchema.safeParse(error).data)) {
				return ScriptReplySchema.parse(await redis.eval(script.source, keys.length, ...keys, ...args));
			}
			throw error;
		}
	};
	return {
		get: (key: string): Promise<string | null> => redis.get(key),
		write: async (valueKey, indexKey, tagKeys, payload, ttlMs, budget): Promise<boolean> =>
			NumberReplySchema.parse(await run(CACHE_WRITE_SCRIPT, [valueKey, indexKey, ...tagKeys], [payload, ttlMs, budget])) === 1,
		drop: async (indexKey, valueKeys): Promise<void> => {
			if (valueKeys.length === 0) {
				return;
			}
			await redis
				.multi()
				.del(...valueKeys)
				.zrem(indexKey, ...valueKeys)
				.exec();
		},
		dropTag: async (tagKey, indexKey): Promise<readonly string[]> => KeysReplySchema.parse(await run(CACHE_DROP_TAG_SCRIPT, [tagKey, indexKey], [])),
		dropAll: async (indexKey): Promise<readonly string[]> => KeysReplySchema.parse(await run(CACHE_DROP_ALL_SCRIPT, [indexKey], [])),
		count: (indexKey: string): Promise<number> => redis.zcard(indexKey),
		takeLease: async (leaseKey, ttlMs): Promise<boolean> => (await redis.set(leaseKey, "1", "PX", ttlMs, "NX")) === "OK",
		releaseLease: async (leaseKey): Promise<void> => {
			await redis.del(leaseKey);
		},
		publish: async (channel, message): Promise<void> => {
			await redis.publish(channel, message);
		},
		memory: async (): Promise<RedisMemoryInfo> => parseMemoryInfo(await redis.info("memory")),
	};
}
