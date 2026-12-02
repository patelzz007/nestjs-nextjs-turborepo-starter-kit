// Reading one entry of a lookup built from the same data the caller walks (an index of a tree by value, a layout by
// row). The caller knows the key is there, but `Map.get` types every read as possibly missing. One helper holds that
// fallback, so each caller states what stands in for a missing entry and no caller repeats the check.

/** The value stored under `key`, or `fallback` when the map holds none. */
export function mapValue<TKey, TValue>(map: ReadonlyMap<TKey, TValue>, key: TKey, fallback: TValue): TValue {
	return map.get(key) ?? fallback;
}
