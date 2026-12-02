// @vitest-environment jsdom
// The code surface off its common path. A streaming block that outgrows its own cap scrolls itself and keeps
// following each new chunk until the reader scrolls it up. A plain (not selectable, no actions) block ignores the
// pointer and the line keys. A selectable block ignores other keys, and scrolls the row it moves to into view.
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CodeBlock } from "@workspace/ui/components/code-block";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

/** Content height of the block's own viewport, and how much of it shows. */
const CONTENT_PX = 900;
const VISIBLE_PX = 300;
const FIVE_LINES = "one\ntwo\nthree\nfour\nfive";

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
	Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
	Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

function viewport(container: HTMLElement): HTMLElement {
	const element = container.querySelector<HTMLElement>("[data-slot=code-block-viewport]");
	if (element === null) {
		throw new Error("no viewport");
	}
	return element;
}

function activeRows(container: HTMLElement): number {
	return container.querySelectorAll("[data-active]").length;
}

describe("code block surface edges", () => {
	it("scrolls a streaming block that outgrows its own cap, until the reader scrolls it up", (): void => {
		Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, get: (): number => CONTENT_PX });
		Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: (): number => VISIBLE_PX });
		const { container, rerender } = render(<CodeBlock code="a" language="ts" highlight={false} streaming />, { wrapper: UiKitTestProviders });
		const own = viewport(container);
		expect(own.scrollTop).toBe(CONTENT_PX);
		own.scrollTop = 0;
		fireEvent.scroll(own);
		rerender(<CodeBlock code={"a\nb"} language="ts" highlight={false} streaming />);
		expect(own.scrollTop).toBe(0);
	});

	it("ignores the pointer and the line keys on a plain block", (): void => {
		const { container } = render(<CodeBlock code={FIVE_LINES} language="txt" highlight={false} />, { wrapper: UiKitTestProviders });
		const row = container.querySelector("[data-code-line]");
		if (row === null) {
			throw new Error("no row");
		}
		fireEvent.pointerOver(row);
		fireEvent.keyDown(viewport(container), { key: "ArrowDown" });
		expect(activeRows(container)).toBe(0);
	});

	it("ignores other keys on a selectable block, and scrolls the row it moves to into view", (): void => {
		const scrollIntoView = vi.fn<(options?: ScrollIntoViewOptions) => void>();
		Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: scrollIntoView });
		const { container } = render(<CodeBlock code={FIVE_LINES} language="txt" highlight={false} selectable />, { wrapper: UiKitTestProviders });
		const scroller = viewport(container);
		fireEvent.keyDown(scroller, { key: "a" });
		expect(scrollIntoView).not.toHaveBeenCalled();
		fireEvent.keyDown(scroller, { key: "End" });
		expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
	});
});
