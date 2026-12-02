// @vitest-environment jsdom
// The emoji picker examples' own handlers: the chat sends nothing for an empty draft and groups my consecutive
// messages (c-emoji-picker-2), the page icon can be removed (c-emoji-picker-4), and the kudos note's Send moves focus
// to the confirmation while Undo brings the draft back with the caret at its end (c-emoji-picker-7).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EmojiPicker2Example } from "../emoji-picker-2";
import { EmojiPicker4Example } from "../emoji-picker-4";
import { EmojiPicker7Example } from "../emoji-picker-7";

const NOTE = "Thanks for the review";
const BUTTON_BOX = DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 32 });
const GLYPH_BOX = DOMRect.fromRect({ x: 10, y: 4, width: 70, height: 24 });

/** A writing direction and the inline-start pull it should produce. */
interface DirectionCase {
	readonly direction: "ltr" | "rtl";
	readonly pull: string;
}

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

function nextFrame(): void {
	act((): void => {
		vi.runAllTimers();
	});
}

function noteField(): HTMLTextAreaElement {
	const field = screen.getByRole("textbox", { name: "Kudos for Daniel Kim" });
	if (!(field instanceof HTMLTextAreaElement)) {
		throw new Error("the note is a textarea");
	}
	return field;
}

describe("EmojiPicker7Example", () => {
	installJsdomUiShims();

	it("focuses the confirmation after Send, and Undo restores the draft with the caret at its end", () => {
		render(<EmojiPicker7Example />, { wrapper: UiKitTestProviders });
		fireEvent.change(noteField(), { target: { value: NOTE } });

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Send kudos" }));
		});
		nextFrame();
		expect(document.activeElement?.textContent).toContain("Posted in #platform");

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Undo" }));
		});
		nextFrame();
		const field = noteField();
		expect(document.activeElement).toBe(field);
		expect(field.value).toBe(NOTE);
		expect(field.selectionStart).toBe(NOTE.length);
	});
});

describe("EmojiPicker2Example", () => {
	installJsdomUiShims();

	it("sends nothing for an empty draft, and runs two of my messages together in one group", () => {
		render(<EmojiPicker2Example />, { wrapper: UiKitTestProviders });
		const log = screen.getByRole("log", { name: "Messages in #launch-crew" });
		const send = screen.getByRole("button", { name: "Send message" });
		const before = log.textContent;

		act((): void => {
			fireEvent.click(send);
		});
		expect(log.textContent).toBe(before);

		const field = screen.getByRole("textbox", { name: "Message #launch-crew" });
		for (const message of ["Ship it", "Tomorrow morning"]) {
			fireEvent.change(field, { target: { value: message } });
			act((): void => {
				fireEvent.click(send);
			});
		}
		// One new group headed "Just now", holding both lines.
		expect(screen.getAllByText("Just now")).toHaveLength(1);
		expect(screen.getByText("Ship it")).toBeTruthy();
		expect(screen.getByText("Tomorrow morning")).toBeTruthy();
	});
});

describe("EmojiPicker4Example", () => {
	installJsdomUiShims();

	it("removes the page icon, leaving the Add icon button and the plain document glyph", () => {
		render(<EmojiPicker4Example />, { wrapper: UiKitTestProviders });
		const [trigger] = screen.getAllByRole("button", { name: /🎯/u });
		act((): void => {
			fireEvent.click(trigger ?? document.body);
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		});
		expect(screen.getByRole("button", { name: "Add icon" })).toBeTruthy();
	});

	it.each<DirectionCase>([
		{ direction: "ltr", pull: "-10px" },
		{ direction: "rtl", pull: "-20px" },
	])("pulls the trigger so its glyph, not its box, sits on the title's $direction edge", ({ direction, pull }) => {
		// The button box spans 0–100px and the glyph inside it 10–80px: 10px of padding at the start, 20px at the end.
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function measure(this: Element): DOMRect {
			return this.matches("svg, [data-slot=emoji-picker-value]") ? GLYPH_BOX : BUTTON_BOX;
		});
		render(
			<div style={{ direction }}>
				<EmojiPicker4Example />
			</div>,
			{ wrapper: UiKitTestProviders },
		);
		const [trigger] = screen.getAllByRole("button", { name: /🎯/u });

		expect(trigger?.parentElement?.style.marginInlineStart).toBe(pull);
	});
});
