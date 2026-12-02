// @vitest-environment jsdom
// The stepper examples' scrolling tab row: the selected tab is brought into view when the row is measured, a tab
// is brought into view when focus lands on it, a tab already in view stays put, and a row that never mounted is
// left alone.
import { act, cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { useRevealTab } from "../stepper-reveal-tab";

/** The row's box: 0…100 px. */
const ROW_BOX = { left: 0, right: 100 };

function rect({ left, right }: { readonly left: number; readonly right: number }): DOMRect {
	return DOMRect.fromRect({ x: left, y: 0, width: right - left, height: 10 });
}

function Row({ current, mounted = true }: { readonly current: number; readonly mounted?: boolean }): React.JSX.Element {
	const rowRef = React.useRef<HTMLDivElement>(null);
	useRevealTab(rowRef, current);
	return mounted ? (
		<div ref={rowRef} data-testid="row">
			<button type="button" role="tab" aria-selected="true">
				<span>Shipping</span>
			</button>
			<button type="button" role="tab" aria-selected="false">
				Review
			</button>
		</div>
	) : (
		<p>no row</p>
	);
}

function tabs(container: HTMLElement): readonly [HTMLElement, HTMLElement] {
	const [selected, other] = container.querySelectorAll<HTMLElement>('[role="tab"]');
	if (selected === undefined || other === undefined) {
		throw new Error("the row has two tabs");
	}
	return [selected, other];
}

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("useRevealTab", () => {
	installJsdomUiShims();

	it("scrolls the selected tab into the middle of the row when the row is measured", () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function measured(this: HTMLElement): DOMRect {
			return this.getAttribute("aria-selected") === "true" ? rect({ left: 140, right: 180 }) : rect(ROW_BOX);
		});
		const { getByTestId } = render(<Row current={1} />);

		// (140 + 180 - 0 - 100) / 2: the tab's centre moves to the row's.
		expect(getByTestId("row").scrollLeft).toBe(110);
	});

	it("scrolls a focused tab into view, leaves one already in view, and ignores focus that lands on no tab", () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function measured(this: HTMLElement): DOMRect {
			return this.getAttribute("aria-selected") === "false" ? rect({ left: -60, right: -20 }) : rect(ROW_BOX);
		});
		const { getByTestId, container } = render(<Row current={1} />);
		const row = getByTestId("row");
		const [selected, other] = tabs(container);
		expect(row.scrollLeft).toBe(0);

		act((): void => {
			selected.focus();
		});
		expect(row.scrollLeft).toBe(0);

		act((): void => {
			other.focus();
		});
		expect(row.scrollLeft).toBe(-90);

		// Focus from a text node (no element to search from) and from the row itself (no tab around it).
		act((): void => {
			selected.firstChild?.firstChild?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
			row.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		});
		expect(row.scrollLeft).toBe(-90);
	});

	it("does nothing for a row that is not on screen", () => {
		const { getByText } = render(<Row current={1} mounted={false} />);

		expect(getByText("no row")).toBeTruthy();
	});
});
