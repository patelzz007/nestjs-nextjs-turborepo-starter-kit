import { Logger } from "@nestjs/common";
import Redis from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeRedis } from "../../../../../e2e/support/fake-redis";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { CacheInvalidationBus } from "../cache-invalidation-bus";
import { cacheInvalidationChannel } from "../cache-keys";
import { CACHE_DROP_ALL_SCRIPT, CACHE_DROP_TAG_SCRIPT, CACHE_WRITE_SCRIPT } from "../cache-scripts";
import { ioredisCacheClient } from "../redis-cache-client";
import type { CacheInvalidationMessage } from "../tiered-app-cache";

const config = createTestTypedConfig();
const CHANNEL = cacheInvalidationChannel(config.redisNamespace);
const MESSAGE: CacheInvalidationMessage = { origin: "instance-b", name: "tenant-routes", keys: ["tenant-1"] };

afterEach(() => {
	vi.restoreAllMocks();
});

describe("CacheInvalidationBus", () => {
	let subscriber: FakeRedis;
	let heard: CacheInvalidationMessage[];

	beforeEach(() => {
		subscriber = new FakeRedis();
		heard = [];
	});

	function bus(client: Redis | null): CacheInvalidationBus {
		const created = new CacheInvalidationBus(config, client);
		created.onMessage((message: CacheInvalidationMessage): void => void heard.push(message));
		return created;
	}

	it("does nothing without a subscriber", async () => {
		const quiet = bus(null);

		await quiet.onModuleInit();
		await quiet.onModuleDestroy();

		expect(heard).toStrictEqual([]);
	});

	it("connects a waiting subscriber, hears its own channel only, ignores a malformed message, and unsubscribes once", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		const connect = vi.spyOn(subscriber.client, "connect");
		const listening = bus(subscriber.client);

		await listening.onModuleInit();
		subscriber.emit(CHANNEL, JSON.stringify(MESSAGE));
		subscriber.emit("someone-else", JSON.stringify(MESSAGE));
		subscriber.emit(CHANNEL, "not json");
		await listening.onModuleDestroy();
		await listening.onModuleDestroy();

		expect(connect).toHaveBeenCalledOnce();
		expect(heard).toStrictEqual([MESSAGE]);
		expect(warn).toHaveBeenCalledOnce();
		expect(subscriber.subscriptions).toStrictEqual([]);
	});

	it("subscribes on an already connected subscriber without connecting it again", async () => {
		subscriber.client.status = "ready";
		const connect = vi.spyOn(subscriber.client, "connect");

		await bus(subscriber.client).onModuleInit();

		expect(connect).not.toHaveBeenCalled();
		expect(subscriber.subscriptions).toStrictEqual([CHANNEL]);
	});
});

describe("ioredisCacheClient", () => {
	let redis: Redis;

	beforeEach(() => {
		redis = new Redis({ lazyConnect: true });
	});

	it("runs a script by its hash, falls back to its source once Redis lost it, and passes on any other failure", async () => {
		const evalsha = vi
			.spyOn(redis, "evalsha")
			.mockResolvedValueOnce(1)
			.mockRejectedValueOnce(new Error("NOSCRIPT No matching script"))
			.mockRejectedValueOnce(new Error("READONLY replica"));
		const evalSource = vi.spyOn(redis, "eval").mockResolvedValueOnce(["v:1", "v:2"]);
		const client = ioredisCacheClient(redis);

		await expect(client.write("v:1", "index", ["tag:a"], "{}", 1_000, 50)).resolves.toBe(true);
		await expect(client.dropTag("tag:a", "index")).resolves.toStrictEqual(["v:1", "v:2"]);
		await expect(client.dropAll("index")).rejects.toThrow("READONLY replica");

		expect(evalsha.mock.calls).toStrictEqual([
			[CACHE_WRITE_SCRIPT.sha, 3, "v:1", "index", "tag:a", "{}", 1_000, 50],
			[CACHE_DROP_TAG_SCRIPT.sha, 2, "tag:a", "index"],
			[CACHE_DROP_ALL_SCRIPT.sha, 1, "index"],
		]);
		expect(evalSource.mock.calls).toStrictEqual([[CACHE_DROP_TAG_SCRIPT.source, 2, "tag:a", "index"]]);
	});

	it("reads, counts, leases, releases and publishes through the plain commands", async () => {
		vi.spyOn(redis, "get").mockResolvedValue("payload");
		vi.spyOn(redis, "zcard").mockResolvedValue(4);
		const set = vi.spyOn(redis, "set").mockResolvedValue("OK");
		const del = vi.spyOn(redis, "del").mockResolvedValue(1);
		const publish = vi.spyOn(redis, "publish").mockResolvedValue(1);
		const client = ioredisCacheClient(redis);

		await expect(client.get("v:1")).resolves.toBe("payload");
		await expect(client.count("index")).resolves.toBe(4);
		await expect(client.takeLease("lease:1", 500)).resolves.toBe(true);
		await client.releaseLease("lease:1");
		await client.publish(CHANNEL, "message");

		expect(set).toHaveBeenCalledWith("lease:1", "1", "PX", 500, "NX");
		expect(del).toHaveBeenCalledWith("lease:1");
		expect(publish).toHaveBeenCalledWith(CHANNEL, "message");
	});

	it("drops values and their index entries in one transaction, and sends nothing for none", async () => {
		const pipeline = redis.multi();
		const exec = vi.spyOn(pipeline, "exec").mockResolvedValue([]);
		const del = vi.spyOn(pipeline, "del");
		const zrem = vi.spyOn(pipeline, "zrem");
		const multi = vi.spyOn(redis, "multi").mockReturnValue(pipeline);
		const client = ioredisCacheClient(redis);

		await client.drop("index", []);
		await client.drop("index", ["v:1", "v:2"]);

		expect(multi).toHaveBeenCalledOnce();
		expect(del).toHaveBeenCalledWith("v:1", "v:2");
		expect(zrem).toHaveBeenCalledWith("index", "v:1", "v:2");
		expect(exec).toHaveBeenCalledOnce();
	});

	it("reads its memory use, limit and policy from INFO memory, and reads a missing limit as none", async () => {
		vi.spyOn(redis, "info")
			.mockResolvedValueOnce("# Memory\r\nused_memory:1024\r\nused_memory_human:1K\r\nmaxmemory:4096\r\nmaxmemory_policy:noeviction\r\n")
			.mockResolvedValueOnce("# Memory\r\n");
		const client = ioredisCacheClient(redis);

		await expect(client.memory()).resolves.toStrictEqual({ usedBytes: 1_024, maxBytes: 4_096, policy: "noeviction" });
		await expect(client.memory()).resolves.toStrictEqual({ usedBytes: 0, maxBytes: null, policy: "unknown" });
	});
});
