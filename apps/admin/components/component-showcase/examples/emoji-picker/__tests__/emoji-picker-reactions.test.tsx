// @vitest-environment jsdom
// The message reactions example (c-emoji-picker-3): a quick reaction adds a pill of your own, pressing it again takes
// it back, and when that empties the pill it goes away and focus moves to the add-reaction button beside the row.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { EmojiPickerData } from "@workspace/ui/lib/emoji-picker/data";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EmojiPicker3Example } from "../emoji-picker-3";

const SAMPLE: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [{ id: "1F64F", emoji: "🙏", label: "folded hands", tags: ["please"], shortcodes: ["pray"], category: "people", version: 1 }],
};

vi.mock("@workspace/ui/lib/emoji-picker/data", async (importOriginal: () => Promise<typeof import("@workspace/ui/lib/emoji-picker/data")>) => ({
	...(await importOriginal()),
	loadEmojiPickerData: (): Promise<EmojiPickerData> => Promise.resolve(SAMPLE),
}));

afterEach((): void => {
	cleanup();
});

/** Opens the add-reaction picker and presses the folded-hands quick reaction once it has loaded. */
async function reactWithFoldedHands(trigger: HTMLElement): Promise<void> {
	act((): void => {
		fireEvent.click(trigger);
	});
	const quick = await screen.findByRole("button", { name: "folded hands" });
	act((): void => {
		fireEvent.click(quick);
	});
}

describe("message reactions", (): void => {
	installJsdomUiShims();

	it("adds your own reaction, then takes it back and returns focus to the add button", async (): Promise<void> => {
		render(<EmojiPicker3Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByTitle("Add reaction");

		await reactWithFoldedHands(trigger);
		expect(await screen.findByRole("button", { name: "folded hands, 1 reaction" })).toBeTruthy();

		await reactWithFoldedHands(trigger);

		expect(screen.queryByRole("button", { name: "folded hands, 1 reaction" })).toBeNull();
		expect(document.activeElement).toBe(trigger);
	});
});
