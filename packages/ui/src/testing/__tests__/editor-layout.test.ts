// @vitest-environment jsdom
// The editor layout stand-in: while installed, elements and ranges answer with empty rectangles; the returned
// function puts back exactly what was there (jsdom's own methods, or nothing where jsdom has none).
import { describe, expect, it } from "vitest";

import { installEditorLayout } from "../editor-layout";

describe("installEditorLayout", () => {
	it("gives elements and ranges empty rectangles, then restores the originals", () => {
		const elementBefore = Object.getOwnPropertyDescriptor(Element.prototype, "getClientRects");
		const rangeRectBefore = Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect");

		const restore = installEditorLayout();
		const range = document.createRange();
		expect(document.createElement("p").getClientRects()).toHaveLength(0);
		expect(Array.from(range.getClientRects())).toEqual([]);
		expect(range.getClientRects().item(0)).toBeNull();
		expect(range.getBoundingClientRect().width).toBe(0);

		restore();
		expect(Object.getOwnPropertyDescriptor(Element.prototype, "getClientRects")).toEqual(elementBefore);
		expect(Object.getOwnPropertyDescriptor(Range.prototype, "getBoundingClientRect")).toEqual(rangeRectBefore);
	});
});
