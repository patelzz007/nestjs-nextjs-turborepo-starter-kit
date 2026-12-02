// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";

import { revealSelectedTab, TAB_REVEAL_MARGIN_PX } from "@/contexts/rewards/components/merchant-rewards-catalog";

/** Where a box sits horizontally; jsdom lays nothing out, so each test places the bar and the tab itself. */
interface Span {
	readonly left: number;
	readonly right: number;
}

const BAR: Span = { left: 0, right: 300 };
const START_SCROLL = 100;

function placed(element: HTMLElement, span: Span): void {
	element.getBoundingClientRect = (): DOMRect => DOMRect.fromRect({ x: span.left, y: 0, width: span.right - span.left, height: 40 });
}

/** A tab bar holding one tab, selected or not, at `tabSpan`. */
function bar(tabSpan: Span, selected = true): HTMLElement {
	const element = document.createElement("div");
	const tab = document.createElement("button");
	tab.setAttribute("role", "tab");
	tab.setAttribute("aria-selected", String(selected));
	element.append(tab);
	document.body.append(element);
	placed(element, BAR);
	placed(tab, tabSpan);
	element.scrollLeft = START_SCROLL;
	return element;
}

afterEach((): void => {
	document.body.replaceChildren();
});

describe("revealSelectedTab", () => {
	it("scrolls forward until a tab cut off at the end shows, with a margin", () => {
		const element = bar({ left: 280, right: 360 });

		revealSelectedTab(element);

		expect(element.scrollLeft).toBe(START_SCROLL + 60 + TAB_REVEAL_MARGIN_PX);
	});

	it("scrolls back until a tab cut off at the start shows, with a margin", () => {
		const element = bar({ left: -50, right: 30 });

		revealSelectedTab(element);

		expect(element.scrollLeft).toBe(START_SCROLL - 50 - TAB_REVEAL_MARGIN_PX);
	});

	it("leaves a fully visible tab where it is", () => {
		const element = bar({ left: 40, right: 120 });

		revealSelectedTab(element);

		expect(element.scrollLeft).toBe(START_SCROLL);
	});

	it("does nothing when no tab is selected", () => {
		const element = bar({ left: 280, right: 360 }, false);

		revealSelectedTab(element);

		expect(element.scrollLeft).toBe(START_SCROLL);
	});
});
