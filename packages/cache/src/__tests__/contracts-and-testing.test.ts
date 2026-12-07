import { describe, expect, it } from "vitest";

import { CacheScopeSchema, CacheTierSchema } from "../contracts";
import { InMemoryCacheStore } from "../testing/in-memory-cache-store";

const TTL_MS = 100;
const BUDGET = 10;

describe("the cache contracts", () => {
	it("name the three scopes and the three tiers, and nothing else", () => {
		expect(CacheScopeSchema.options).toStrictEqual(["tenant", "user", "platform"]);
		expect(CacheTierSchema.options).toStrictEqual(["local", "shared", "two-tier"]);
		expect(CacheTierSchema.safeParse("disk").success).toBe(false);
	});
});

describe("InMemoryCacheStore", () => {
	it("forgets an index member once it expires, as the write script does", async () => {
		let now = 0;
		const client = new InMemoryCacheStore((): number => now).client();
		await client.write("value:1", "index", [], "payload", TTL_MS, BUDGET);
		await expect(client.count("index")).resolves.toBe(1);

		now += TTL_MS;

		await expect(client.count("index")).resolves.toBe(0);
		await expect(client.get("value:1")).resolves.toBeNull();
	});

	it("drops nothing for a tag nothing was filed under", async () => {
		const client = new InMemoryCacheStore((): number => 0).client();

		await expect(client.dropTag("tag:none", "index")).resolves.toStrictEqual([]);
	});
});
