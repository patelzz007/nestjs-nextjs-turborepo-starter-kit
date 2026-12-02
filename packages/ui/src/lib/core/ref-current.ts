import type * as React from "react";

/**
 * What a ref holds, read by a handler that only runs while its owner is mounted: a pick from a popover that sits
 * beside a field, a key press on the element itself, a toolbar button beside the widget whose API the ref captures.
 * An empty ref there is a broken invariant, so it throws rather than letting the handler skip its work silently.
 * `name` says what the ref holds, for the error.
 */
export function requireCurrent<TValue>(ref: React.RefObject<TValue | null>, name: string): TValue {
	const current = ref.current;
	if (current === null) {
		throw new Error(`The ${name} is not mounted`);
	}
	return current;
}
