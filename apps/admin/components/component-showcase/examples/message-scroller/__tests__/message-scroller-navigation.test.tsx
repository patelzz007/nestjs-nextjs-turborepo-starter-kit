// @vitest-environment jsdom
// The message scroller examples' own controls: the history chip says there are earlier messages once the transcript
// is scrolled down from its top, and the turn navigator jumps to the next question.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { MessageScroller5Example } from "../message-scroller-5";
import { MessageScroller6Example } from "../message-scroller-6";

/** Past the scroller's 8px edge threshold, so the transcript counts as scrolled away from its start. */
const SCROLLED_PX = 120;
/** The stub layout: a square viewport, and every message a short row this far below its top. */
const VIEW_PX = 400;
const MESSAGE_TOP_PX = 200;
const MESSAGE_PX = 50;

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("message scroller navigation", () => {
	installJsdomUiShims();

	it("says earlier messages are above once the transcript is scrolled down", () => {
		render(<MessageScroller5Example />, { wrapper: UiKitTestProviders });
		const viewport = screen.getByRole("region", { name: "Support escalation transcript" });
		expect(screen.getByText("Top of thread")).toBeTruthy();

		Object.defineProperty(viewport, "scrollTop", { configurable: true, value: SCROLLED_PX });
		act((): void => {
			fireEvent.scroll(viewport);
		});

		expect(screen.getByText("Earlier messages above")).toBeTruthy();
	});

	it("jumps to the next question", () => {
		// Every message sits below the viewport's top, so a jump has somewhere to scroll to.
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
			return this.hasAttribute("data-message-id") ? new DOMRect(0, MESSAGE_TOP_PX, VIEW_PX, MESSAGE_PX) : new DOMRect(0, 0, VIEW_PX, VIEW_PX);
		});
		render(<MessageScroller6Example />, { wrapper: UiKitTestProviders });
		const scrollTo = vi.spyOn(Element.prototype, "scrollTo");

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Next turn" }));
		});

		expect(scrollTo).toHaveBeenCalled();
	});
});
