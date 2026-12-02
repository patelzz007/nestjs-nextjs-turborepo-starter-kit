import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { itemsOfShard, SHOWCASE_SWEEP_SHARDS, SWEPT_EXAMPLES } from "../showcase-sweep";

const SWEEP_TESTS = path.resolve(import.meta.dirname, "../../components/component-showcase/__tests__");

/** Every shard of `items`, in order. */
function allShards<Item>(items: readonly Item[], shards: number): Item[][] {
	return Array.from({ length: shards }, (_unused: undefined, shard: number): Item[] => itemsOfShard(items, shard, shards));
}

describe("itemsOfShard", () => {
	it("puts every item in exactly one shard, every n-th item together", () => {
		expect(allShards(["a", "b", "c", "d", "e", "f", "g"], 3)).toEqual([
			["a", "d", "g"],
			["b", "e"],
			["c", "f"],
		]);
	});

	it("leaves the last shards empty when there are fewer items than shards", () => {
		expect(allShards(["a"], 3)).toEqual([["a"], [], []]);
	});

	it("gives one shard everything, and nothing from no items", () => {
		expect(itemsOfShard(["a", "b"], 0, 1)).toEqual(["a", "b"]);
		expect(itemsOfShard([], 0, 2)).toEqual([]);
	});

	it.each([
		[-1, 4],
		[4, 4],
		[1.5, 4],
	])("refuses shard %d of %d", (shard: number, shards: number) => {
		expect(() => itemsOfShard(["a"], shard, shards)).toThrow(RangeError);
	});

	it.each([0, -2, 2.5])("refuses %d shards", (shards: number) => {
		expect(() => itemsOfShard(["a"], 0, shards)).toThrow(RangeError);
	});
});

describe("the showcase sweep", () => {
	it("sweeps every example once, across shards that all have work", () => {
		const split = allShards(SWEPT_EXAMPLES, SHOWCASE_SWEEP_SHARDS);

		expect(SWEPT_EXAMPLES.length).toBeGreaterThan(0);
		expect(split.flat()).toHaveLength(SWEPT_EXAMPLES.length);
		expect(new Set(split.flat()).size).toBe(SWEPT_EXAMPLES.length);
		expect(split.every((shard): boolean => shard.length > 0)).toBe(true);
	});

	it("has one test file per shard, each running its own shard", () => {
		// `filter` returns a fresh array, so sorting it in place touches nothing else.
		const files = readdirSync(SWEEP_TESTS)
			.filter((name: string): boolean => /^showcase-sweep-\d+\.test\.tsx$/u.test(name))
			.sort((left: string, right: string): number => left.localeCompare(right, "en", { numeric: true }));

		expect(files).toEqual(Array.from({ length: SHOWCASE_SWEEP_SHARDS }, (_unused: undefined, shard: number): string => `showcase-sweep-${String(shard + 1)}.test.tsx`));
		files.forEach((name: string, shard: number): void => {
			expect(readFileSync(path.join(SWEEP_TESTS, name), "utf8")).toContain(`describeShowcaseSweep(${String(shard)});`);
		});
	});
});
