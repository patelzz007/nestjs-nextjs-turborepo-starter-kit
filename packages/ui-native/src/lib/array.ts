// Reading one item of a list by a computed index. `noUncheckedIndexedAccess` types every read as possibly missing,
// even where the index is known to be in range (a neighbour of a visited item, a clamped position, a code within a
// table's span). One helper holds that fallback, so each caller states what stands in for a missing item and no
// caller repeats the check.

/** The item at `index` (negative counts from the end, like `Array.prototype.at`), or `fallback` past either end. */
export function itemAt<TItem>(items: readonly TItem[], index: number, fallback: TItem): TItem {
	return items.at(index) ?? fallback;
}
