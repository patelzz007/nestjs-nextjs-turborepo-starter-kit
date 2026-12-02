// That each split test has one file per shard is checked in Node, where the files can be read:
// packages/tooling/src/mobile-jest/__tests__/mobile-test-files.test.ts.
import { SHOWCASE_FEATURE_SETS } from "../../src/features/showcase/generated/feature-sets";
import { itemsOfShard } from "../shards";
import { SHOWCASE_SWEEP_SHARDS } from "../showcase-sweep";
import { TRACE_ANCHORS, TRACE_PLAY_OUT_SHARDS } from "../trace-play-out";

/** Every shard of `items`, in order. */
function allShards<Item>(items: readonly Item[], shards: number): Item[][] {
	return Array.from({ length: shards }, (_unused: undefined, shard: number): Item[] => itemsOfShard(items, shard, shards));
}

describe("itemsOfShard", () => {
	it("puts every item in exactly one shard", () => {
		const items = ["a", "b", "c", "d", "e", "f", "g"];

		const shards = allShards(items, 3);

		expect(shards).toEqual([
			["a", "d", "g"],
			["b", "e"],
			["c", "f"],
		]);
		expect(shards.flat().toSorted()).toEqual(items);
	});

	it("leaves the last shards empty when there are fewer items than shards", () => {
		expect(allShards(["a"], 3)).toEqual([["a"], [], []]);
	});

	it("gives one shard everything", () => {
		expect(itemsOfShard(["a", "b"], 0, 1)).toEqual(["a", "b"]);
	});

	it("gives nothing from no items", () => {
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

describe.each([
	{ split: "the showcase sweep", shards: SHOWCASE_SWEEP_SHARDS, items: [...SHOWCASE_FEATURE_SETS.keys()] },
	{ split: "the trace play-out", shards: TRACE_PLAY_OUT_SHARDS, items: [...TRACE_ANCHORS] },
])("$split", ({ shards, items }) => {
	it("covers every item, each in one shard, none empty", () => {
		const split = allShards(items, shards);

		expect(items.length).toBeGreaterThan(0);
		expect(split.flat().toSorted()).toEqual(items.toSorted());
		expect(new Set(split.flat()).size).toBe(items.length);
		expect(split.every((shard: string[]): boolean => shard.length > 0)).toBe(true);
	});
});
