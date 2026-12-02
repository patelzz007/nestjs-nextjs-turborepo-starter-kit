import { useEffect, type RefObject } from "react";

/**
 * Keeps a scrolling row of step tabs showing the tab that matters. Past the collapsed width (many steps in a small
 * box) the row scrolls, so the current step comes back into view when it changes or the row resizes, and a tab comes
 * into view when focus lands on it (the browser leaves a half-hidden one where it is). Only the row scrolls, never
 * the page. `current` is the step shown: the row is re-measured whenever it changes.
 */
export function useRevealTab(rowRef: RefObject<HTMLElement | null>, current: number): void {
	useEffect((): (() => void) | undefined => {
		const row = rowRef.current;
		if (row === null) return undefined;
		const reveal = (tab: Element | null): void => {
			if (tab === null) return;
			const box = row.getBoundingClientRect();
			const { left, right } = tab.getBoundingClientRect();
			if (left < box.left || right > box.right) {
				row.scrollLeft += (left + right - box.left - box.right) / 2;
			}
		};
		const onFocus = (event: FocusEvent): void => {
			reveal(event.target instanceof Element ? event.target.closest('[role="tab"]') : null);
		};
		const observer = new ResizeObserver((): void => {
			reveal(row.querySelector('[aria-selected="true"]'));
		});
		observer.observe(row);
		row.addEventListener("focusin", onFocus);
		return (): void => {
			observer.disconnect();
			row.removeEventListener("focusin", onFocus);
		};
	}, [current, rowRef]);
}
