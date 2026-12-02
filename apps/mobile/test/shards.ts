// Splitting one long test across several files. Jest runs one test file in one worker, so a file that does a lot sets
// the whole suite's wall time while the other workers sit idle; split across files, its parts run side by side.

/**
 * The items of shard `shard` (0-based) of `shards`: every `shards`-th item, starting at `shard`. Taking every n-th
 * item, not a block, spreads the slow items across the shards.
 */
export function itemsOfShard<Item>(items: readonly Item[], shard: number, shards: number): Item[] {
	if (!Number.isInteger(shards) || shards < 1) {
		throw new RangeError(`A split needs at least one shard, not ${String(shards)}`);
	}
	if (!Number.isInteger(shard) || shard < 0 || shard >= shards) {
		throw new RangeError(`Shard ${String(shard)} is outside 0…${String(shards - 1)}`);
	}
	return items.filter((_item: Item, position: number): boolean => position % shards === shard);
}
