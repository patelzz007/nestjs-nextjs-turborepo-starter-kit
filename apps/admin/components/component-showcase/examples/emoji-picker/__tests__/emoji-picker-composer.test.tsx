// @vitest-environment jsdom
// The comment composer that completes `:shortcodes` (c-emoji-picker-6), used from the keyboard: the draft's
// unfinished `:fire` opens the suggestions, the arrows move through them, Escape hides them for that word, Tab or
// Enter takes one, a typed `:code:` turns into its emoji, a pointer picks one, Ctrl+Enter posts, and an empty post
// only sends the reader back to the field.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EmojiPickerData } from "@workspace/ui/lib/emoji-picker/data";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EmojiPicker6Example } from "../emoji-picker-6";

const SAMPLE_DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F525", emoji: "🔥", label: "fire", tags: ["flame", "hot"], shortcodes: ["fire"], category: "travel", version: 0.6 },
		{ id: "1F692", emoji: "🚒", label: "fire engine", tags: ["engine"], shortcodes: ["fire_engine"], category: "travel", version: 0.6 },
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face", "smile"], shortcodes: ["grinning"], category: "smileys", version: 1 },
	],
};

function loadSampleData(): Promise<EmojiPickerData> {
	return Promise.resolve(SAMPLE_DATA);
}

vi.mock("@workspace/ui/lib/emoji-picker/data", async (importOriginal: () => Promise<typeof import("@workspace/ui/lib/emoji-picker/data")>) => ({
	...(await importOriginal()),
	loadEmojiPickerData: loadSampleData,
}));

afterEach((): void => {
	cleanup();
});

function field(): HTMLInputElement {
	const input = screen.getByRole("combobox", { name: "Add a comment" });
	if (!(input instanceof HTMLInputElement)) {
		throw new Error("the composer field is an input");
	}
	return input;
}

function type(value: string): void {
	const input = field();
	fireEvent.change(input, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
}

describe("the shortcode composer", () => {
	installJsdomUiShims();

	it("moves through the suggestions, hides them for the word, and takes one with Tab", async () => {
		render(<EmojiPicker6Example />, { wrapper: UiKitTestProviders });
		const list = await screen.findByRole("listbox", { name: "Emoji suggestions" });
		expect(within(list).getAllByRole("option").length).toBeGreaterThan(1);

		fireEvent.keyDown(field(), { key: "ArrowDown" });
		fireEvent.keyDown(field(), { key: "ArrowUp" });
		fireEvent.keyDown(field(), { key: "ArrowUp" });
		fireEvent.keyDown(field(), { key: "Escape" });
		expect(screen.queryByRole("listbox", { name: "Emoji suggestions" })).toBeNull();

		type("So much cleaner now :fir");
		expect(await screen.findByRole("listbox", { name: "Emoji suggestions" })).toBeTruthy();
		fireEvent.keyDown(field(), { key: "Tab" });
		await waitFor((): void => {
			expect(field().value).toContain("🔥");
		});
	});

	it("turns a finished :code: into its emoji, and takes a suggestion with Enter or a pointer", async () => {
		render(<EmojiPicker6Example />, { wrapper: UiKitTestProviders });
		await screen.findByRole("listbox", { name: "Emoji suggestions" });

		type("Ship it :grinning:");
		await waitFor((): void => {
			expect(field().value).toBe("Ship it 😀");
		});
		type("Ship it :nosuchcode:");
		expect(field().value).toBe("Ship it :nosuchcode:");

		type("Hot :fire");
		await screen.findByRole("listbox", { name: "Emoji suggestions" });
		fireEvent.keyDown(field(), { key: "Enter" });
		await waitFor((): void => {
			expect(field().value).toContain("🔥");
		});

		type("Engine :fire");
		const [, engine] = within(await screen.findByRole("listbox", { name: "Emoji suggestions" })).getAllByRole("option");
		expect(engine).toBeDefined();
		fireEvent.pointerMove(engine ?? document.body);
		fireEvent.click(engine ?? document.body);
		await waitFor((): void => {
			expect(field().value).toContain("🚒");
		});
	});

	it("leaves an IME's Enter and keys the list does not use to the field", async () => {
		render(<EmojiPicker6Example />, { wrapper: UiKitTestProviders });
		await screen.findByRole("listbox", { name: "Emoji suggestions" });
		type("Hot :fire");
		await screen.findByRole("listbox", { name: "Emoji suggestions" });

		// Enter that confirms a composition belongs to the input method, not to the list.
		fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
		// A caret move is the field's own, so the list stays as it was.
		fireEvent.keyDown(field(), { key: "ArrowLeft" });

		expect(field().value).toBe("Hot :fire");
		expect(screen.getByRole("listbox", { name: "Emoji suggestions" })).toBeTruthy();
	});

	it("takes a suggestion mid-sentence without doubling the space after it, and keeps the field focused through a press on the list", async () => {
		render(<EmojiPicker6Example />, { wrapper: UiKitTestProviders });
		await screen.findByRole("listbox", { name: "Emoji suggestions" });

		// The caret sits right after `:fire`, with ` later` still to come.
		const value = "Hot :fire later";
		const caret = "Hot :fire".length;
		fireEvent.change(field(), { target: { value, selectionStart: caret, selectionEnd: caret } });
		const list = await screen.findByRole("listbox", { name: "Emoji suggestions" });
		expect(fireEvent.pointerDown(list)).toBe(false);

		fireEvent.keyDown(field(), { key: "Enter" });
		await waitFor((): void => {
			expect(field().value).toBe("Hot 🔥 later");
		});
	});

	it("inserts a picked emoji at the caret", async () => {
		render(<EmojiPicker6Example />, { wrapper: UiKitTestProviders });
		await screen.findByRole("listbox", { name: "Emoji suggestions" });
		type("Nice ");

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Add emoji" }));
		});
		// jsdom lays out no rows for the picker's virtual grid, so the emoji is found through the search and taken with Enter.
		const search = await screen.findByPlaceholderText(/Search/u);
		act((): void => {
			fireEvent.change(search, { target: { value: "grinning" } });
		});
		await waitFor((): void => {
			fireEvent.keyDown(search, { key: "Enter" });
			expect(field().value).toBe("Nice 😀");
		});

		await waitFor((): void => {
			expect(field().value).toBe("Nice 😀");
		});
	});

	it("posts with Ctrl+Enter, and an empty post goes back to the field", async () => {
		render(<EmojiPicker6Example />, { wrapper: UiKitTestProviders });
		await screen.findByRole("listbox", { name: "Emoji suggestions" });

		type("Looks great");
		fireEvent.keyDown(field(), { key: "Enter", ctrlKey: true });
		await waitFor((): void => {
			expect(within(screen.getByRole("log", { name: "Comments" })).getByText("Looks great")).toBeTruthy();
		});
		expect(field().value).toBe("");

		fireEvent.click(screen.getByRole("button", { name: "Post comment" }));
		expect(document.activeElement).toBe(field());

		fireEvent.blur(field());
		fireEvent.focus(field());
		fireEvent.keyDown(field(), { key: "a" });
	});
});
