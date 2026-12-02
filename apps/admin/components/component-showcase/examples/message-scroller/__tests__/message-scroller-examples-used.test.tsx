// @vitest-environment jsdom
// The message scroller examples on their timers: the assistant thread sends nothing for a blank question, answers
// only the latest of two quick questions, and drops a pending answer when it unmounts; the history thread loads
// earlier pages until everything is loaded.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { MessageScroller3Example } from "../message-scroller-3";
import { MessageScroller5Example } from "../message-scroller-5";

/** Longer than either example's own delay (900 ms for an answer, 700 ms for a page). */
const PAST_ANY_DELAY_MS = 1_000;
/** More pages than the history holds, so the loop always reaches the end. */
const MAX_PAGES = 20;

beforeEach((): void => {
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

function ask(question: string): void {
	const field = screen.getByRole("textbox", { name: "Message Nimbus" });
	fireEvent.change(field, { target: { value: question } });
	const form = field.closest("form");
	if (form === null) {
		throw new Error("the composer is a form");
	}
	act((): void => {
		fireEvent.submit(form);
	});
}

describe("message scroller examples, used", () => {
	installJsdomUiShims();

	it("sends nothing for a blank question, answers the latest of two quick ones, and drops an answer on unmount", () => {
		const { unmount } = render(<MessageScroller3Example />, { wrapper: UiKitTestProviders });
		const thread = screen.getByLabelText("Release notes thread");
		const blank = thread.textContent;

		ask("   ");
		expect(thread.textContent).toBe(blank);

		ask("What changed?");
		ask("And the API?");
		expect(screen.getByText("What changed?")).toBeTruthy();
		const asked = thread.textContent;
		act((): void => {
			vi.advanceTimersByTime(PAST_ANY_DELAY_MS);
		});
		// One answer arrives: the second question replaced the first one's pending answer.
		const answered = thread.textContent;
		expect(answered).not.toBe(asked);
		act((): void => {
			vi.advanceTimersByTime(PAST_ANY_DELAY_MS);
		});
		expect(thread.textContent).toBe(answered);

		ask("One more?");
		unmount();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("loads earlier pages until the whole history is shown, and stops a load on unmount", () => {
		const { unmount } = render(<MessageScroller5Example />, { wrapper: UiKitTestProviders });

		for (let page = 0; page < MAX_PAGES && screen.queryByRole("button", { name: "All loaded" }) === null; page += 1) {
			act((): void => {
				fireEvent.click(screen.getByRole("button", { name: "Load earlier" }));
			});
			act((): void => {
				vi.advanceTimersByTime(PAST_ANY_DELAY_MS);
			});
		}
		expect(screen.getByRole("button", { name: "All loaded" })).toHaveProperty("disabled", true);
		unmount();

		render(<MessageScroller5Example />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Load earlier" }));
		});
		cleanup();
		expect(vi.getTimerCount()).toBe(0);
	});
});
