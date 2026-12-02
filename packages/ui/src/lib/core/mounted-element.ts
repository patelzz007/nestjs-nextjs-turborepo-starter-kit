import type * as React from "react";

/**
 * The element behind a ref the caller KNOWS is attached: an effect of the component that renders it, a frame that
 * effect scheduled (and cancels on cleanup), or a handler on an element that only exists while it does. React attaches
 * refs before it runs effects, so a missing element is a broken invariant, and it throws rather than skipping work.
 */
export function mountedElement<TElement extends Element>(ref: React.RefObject<TElement | null>, name: string): TElement {
	const element = ref.current;
	if (element === null) {
		throw new Error(`${name} is not mounted`);
	}
	return element;
}
