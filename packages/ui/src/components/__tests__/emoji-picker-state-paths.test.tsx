// @vitest-environment jsdom
// The emoji picker's state paths. A category tab jumps to its section, clearing a search on the way. With `max`
// reached, a further pick is refused while a picked emoji can still be taken back. A disabled picker picks nothing.
// A skin tone kept in memory (no storage key) still applies. Custom categories take their own label. A failed
// `required` check hands focus to the search, or lets go of it when the picker has nothing to focus.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EmojiPicker, EmojiPickerCategories, EmojiPickerList, EmojiPickerPanel, EmojiPickerSearch, EmojiPickerSkinTone, type EmojiPickerData } from "../emoji-picker";
import { resetEmojiPickerDataCache } from "@workspace/ui/lib/emoji-picker/data";

const DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"] },
		{ id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet"], shortcodes: ["cat"], category: "nature", version: 0.6 },
	],
};

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	window.localStorage.clear();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	resetEmojiPickerDataCache();
	window.localStorage.clear();
});

function option(name: string): HTMLElement {
	return screen.getByRole("option", { name: new RegExp(name, "iu") });
}

describe("emoji picker state", () => {
	it("jumps to a category, clearing a search on the way", (): void => {
		render(
			<EmojiPicker data={DATA} emojiVersion={16} columns={2} recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerSearch />
					<EmojiPickerCategories />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const search = screen.getByRole("combobox");
		act((): void => {
			fireEvent.change(search, { target: { value: "cat" } });
		});
		const [, second] = screen.getAllByRole("tab");
		if (second === undefined) {
			throw new Error("no second tab");
		}
		act((): void => {
			fireEvent.click(second);
		});
		expect(search).toHaveProperty("value", "");
	});

	it("refuses a pick past max but takes a picked one back, and picks nothing while disabled", (): void => {
		const onValueChange = vi.fn<(values: readonly string[]) => void>();
		const { rerender } = render(
			<EmojiPicker
				data={DATA}
				emojiVersion={16}
				columns={2}
				multiple
				max={1}
				defaultValue={["😀"]}
				onValueChange={onValueChange}
				recentStorageKey={null}
				skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(option("cat face"));
		});
		expect(onValueChange).not.toHaveBeenCalled();
		act((): void => {
			fireEvent.click(option("grinning face"));
		});
		expect(onValueChange).toHaveBeenLastCalledWith([]);

		rerender(
			<EmojiPicker data={DATA} emojiVersion={16} columns={2} multiple disabled recentStorageKey={null} skinToneStorageKey={null} onValueChange={onValueChange}>
				<EmojiPickerPanel>
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
		);
		onValueChange.mockClear();
		act((): void => {
			fireEvent.click(option("cat face"));
		});
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("keeps a skin tone in memory without a storage key, and labels a custom category", (): void => {
		const onEmojiSelect = vi.fn<(selection: { readonly value: string }) => void>();
		render(
			<EmojiPicker
				data={DATA}
				emojiVersion={16}
				columns={2}
				recentStorageKey={null}
				skinToneStorageKey={null}
				customEmojis={[{ id: "party-parrot", label: "Party parrot", src: "/parrot.gif", category: "team" }]}
				customCategories={[{ id: "team", label: "Team picks" }]}
				onEmojiSelect={onEmojiSelect}>
				<EmojiPickerPanel>
					<EmojiPickerSkinTone />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByText("Team picks")).toBeTruthy();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /skin tone/iu }));
		});
		const [, darker] = screen.getAllByRole("menuitemradio");
		if (darker !== undefined) {
			act((): void => {
				fireEvent.click(darker);
			});
		}
		act((): void => {
			fireEvent.click(option("thumbs up"));
		});
		expect(onEmojiSelect.mock.lastCall?.at(0)?.value).not.toBe("👍");
	});

	it("hands a failed required check's focus to the search, or lets it go", (): void => {
		const { unmount } = render(
			<EmojiPicker data={DATA} emojiVersion={16} name="reaction" required recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerSearch />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const field = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('input[name="reaction"]');
		act((): void => {
			field()?.focus();
		});
		expect(document.activeElement).toBe(screen.getByRole("combobox"));
		unmount();

		render(
			<EmojiPicker data={DATA} emojiVersion={16} name="reaction" required recentStorageKey={null} skinToneStorageKey={null}>
				<span>Nothing to focus</span>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			field()?.focus();
		});
		expect(document.activeElement).not.toBe(field());
	});
});
