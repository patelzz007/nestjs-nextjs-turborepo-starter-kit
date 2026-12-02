// @vitest-environment jsdom
// The thread reply example with team emoji (c-emoji-picker-5): a picked emoji goes in at the caret as a token of its
// own (a space before it unless the text already ends in one, a space after unless the rest already starts with one),
// Enter sends a draft as a reply, and Enter on an empty draft sends nothing.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { EmojiPickerData } from "@workspace/ui/lib/emoji-picker/data";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EmojiPicker5Example } from "../emoji-picker-5";

const SAMPLE: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 }],
};

vi.mock("@workspace/ui/lib/emoji-picker/data", async (importOriginal: () => Promise<typeof import("@workspace/ui/lib/emoji-picker/data")>) => ({
	...(await importOriginal()),
	loadEmojiPickerData: (): Promise<EmojiPickerData> => Promise.resolve(SAMPLE),
}));

afterEach((): void => {
	cleanup();
});

function field(): HTMLInputElement {
	const input = screen.getByRole("textbox", { name: "Reply to thread" });
	if (!(input instanceof HTMLInputElement)) {
		throw new Error("the reply field is an input");
	}
	return input;
}

/** Types `value` and puts the caret at `caret`. */
function typeWithCaret(value: string, caret: number): void {
	fireEvent.change(field(), { target: { value } });
	field().setSelectionRange(caret, caret);
}

/** Opens the picker and, once its data has loaded, picks the team's "Ship it" emoji. */
async function pickShipIt(): Promise<void> {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: "Add emoji" }));
	});
	// After the first pick it also shows under the recent emoji.
	const [option] = await screen.findAllByRole("option", { name: "Ship it" });
	if (option === undefined) {
		throw new Error("no Ship it emoji");
	}
	act((): void => {
		fireEvent.click(option);
	});
}

describe("the thread reply composer", () => {
	installJsdomUiShims();

	it("pads a picked emoji into a token of its own at the caret", async () => {
		render(<EmojiPicker5Example />, { wrapper: UiKitTestProviders });

		typeWithCaret("ready", "ready".length);
		await pickShipIt();
		expect(field().value).toMatch(/^ready :[a-z]+: $/u);

		typeWithCaret("go now", "go".length);
		await pickShipIt();
		expect(field().value).toMatch(/^go :[a-z]+: now$/u);

		typeWithCaret("", 0);
		await pickShipIt();
		expect(field().value).toMatch(/^:[a-z]+: $/u);
	});

	it("sends a draft on Enter, and nothing for an empty one", () => {
		render(<EmojiPicker5Example />, { wrapper: UiKitTestProviders });
		const replies = (): number => within(screen.getByRole("log", { name: "Replies" })).getAllByText(/./u).length;
		const before = replies();

		fireEvent.keyDown(field(), { key: "Enter" });
		expect(replies()).toBe(before);

		fireEvent.change(field(), { target: { value: "Shipping at 5" } });
		fireEvent.keyDown(field(), { key: "Enter" });
		expect(within(screen.getByRole("log", { name: "Replies" })).getByText("Shipping at 5")).toBeTruthy();
		expect(field().value).toBe("");
	});
});
