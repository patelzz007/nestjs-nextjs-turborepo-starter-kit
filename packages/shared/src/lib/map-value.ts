/**
 * Reading one entry of a lookup built from the same data the caller walks (an index of a tree by value, a load state
 * by key). `Map.get` types every read as possibly missing; one helper holds that fallback, so each caller states what
 * stands in for a missing entry and no caller repeats the check. (ui-native keeps the same helper in `lib/map.ts`.)
 */

/** The value stored under `key`, or `fallback` when the map holds none. */
export function mapValue<TKey, TValue, TFallback = TValue>(map: ReadonlyMap<TKey, TValue>, key: TKey, fallback: TFallback): TValue | TFallback {
	return map.get(key) ?? fallback;
}

/**
 * The value stored under a `key` the caller KNOWS the map holds (a key read off an element the map's own entries
 * rendered). A missing entry is a broken invariant, so it throws rather than letting the caller skip work silently.
 * `name` says what the key names, for the error.
 */
export function requireMapValue<TKey, TValue>(map: ReadonlyMap<TKey, TValue>, key: TKey, name: string): TValue {
	const value = map.get(key);
	if (value === undefined) {
		throw new Error(`${name} "${String(key)}" is not known`);
	}
	return value;
}
