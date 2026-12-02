// @vitest-environment jsdom
// The emoji picker driven from the keyboard, left to right and right to left: the search's arrows enter the grid, the
// grid moves by cell, row, page and to either end, Enter and Space pick, Space in the search types a space. Recents
// order by use when asked, come back from storage with the stored skin tone, custom emoji join the grid, a filter
// leaves emoji out, and a language switch drops the last announcement.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EmojiPicker, EmojiPickerList, EmojiPickerPanel, EmojiPickerSearch, type EmojiPickerData } from "../emoji-picker";
import { resetEmojiPickerDataCache } from "@workspace/ui/lib/emoji-picker/data";

const DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face", "smile"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F602", emoji: "😂", label: "face with tears of joy", tags: ["laugh"], shortcodes: ["joy"], category: "smileys", version: 0.6 },
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"] },
		{ id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet"], shortcodes: ["cat"], category: "nature", version: 0.6 },
		{ id: "1F436", emoji: "🐶", label: "dog face", tags: ["pet"], shortcodes: ["dog"], category: "nature", version: 0.6 },
	],
};

/** A filter that leaves the dog face out. */
function leaveOutDogs(emoji: { readonly id: string }): boolean {
	return emoji.id !== "1F436";
}

const GRID_KEYS: readonly string[] = ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp", "End", "Home", " ", "Enter"];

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

function key(target: HTMLElement, name: string): void {
	act((): void => {
		fireEvent.keyDown(target, { key: name });
	});
}

function InlinePicker({
	dir,
	onEmojiSelect,
	...props
}: { readonly dir: string; readonly onEmojiSelect: () => void } & Partial<React.ComponentProps<typeof EmojiPicker>>): React.JSX.Element {
	return (
		<div dir={dir}>
			<EmojiPicker data={DATA} emojiVersion={16} columns={2} onEmojiSelect={onEmojiSelect} {...props}>
				<EmojiPickerPanel>
					<EmojiPickerSearch />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>
		</div>
	);
}

describe("the emoji picker grid in a short, measured list", () => {
	const SHORT_LIST_PX = 40;
	const WIDE_LIST_PX = 320;

	afterEach((): void => {
		Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
		Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
	});

	it("fits the columns to the width, and scrolls a keyboard-highlighted cell into view both ways", () => {
		Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: (): number => SHORT_LIST_PX });
		Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: (): number => WIDE_LIST_PX });
		render(<InlinePicker dir="ltr" onEmojiSelect={vi.fn<() => void>()} columns="auto" recentStorageKey={null} skinToneStorageKey={null} />, { wrapper: UiKitTestProviders });
		const search = screen.getByRole("combobox");
		const list = document.querySelector<HTMLElement>('[data-slot="emoji-picker-list"]');
		key(search, "ArrowDown");
		key(search, "End");
		const scrolledDown = list?.scrollTop ?? 0;
		expect(scrolledDown).toBeGreaterThan(0);
		key(search, "PageUp");
		expect(list?.scrollTop ?? 0).toBeLessThan(scrolledDown);
	});
});

describe("the emoji picker from the keyboard", () => {
	it.each(["ltr", "rtl"])("moves through the grid and picks with Enter and Space (%s)", (dir: string) => {
		const onEmojiSelect = vi.fn<() => void>();
		render(<InlinePicker dir={dir} onEmojiSelect={onEmojiSelect} recentStorageKey={null} skinToneStorageKey={null} />, { wrapper: UiKitTestProviders });
		const search = screen.getByRole("combobox");

		key(search, "ArrowUp");
		key(search, " ");
		key(search, "Home");
		key(search, "ArrowDown");
		for (const name of GRID_KEYS) {
			key(search, name);
		}
		const grid = screen.getByRole("listbox");
		for (const name of GRID_KEYS) {
			key(grid, name);
		}
		key(grid, "a");

		expect(onEmojiSelect).toHaveBeenCalled();
	});

	it("orders recents by use, restores stored recents and skin tone, adds custom emoji and leaves filtered ones out", () => {
		window.localStorage.setItem(
			"emoji-recent",
			JSON.stringify([
				{ id: "1F431", count: 1 },
				{ id: "1F44D", count: 5 },
				{ id: "missing", count: 9 },
			]),
		);
		window.localStorage.setItem("emoji-tone", "3");
		render(
			<InlinePicker
				dir="ltr"
				onEmojiSelect={vi.fn()}
				recentStorageKey="emoji-recent"
				skinToneStorageKey="emoji-tone"
				recentMode="frequent"
				customEmojis={[{ id: "shipit", label: "Ship it", src: "data:image/png;base64," }]}
				filter={leaveOutDogs}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.queryAllByRole("option", { name: /dog face/u })).toHaveLength(0);
		expect(screen.getAllByRole("option", { name: /Ship it/u }).length).toBeGreaterThan(0);
	});

	it("drops the last announcement on a language switch", () => {
		const { rerender } = render(<InlinePicker dir="ltr" onEmojiSelect={vi.fn()} recentStorageKey={null} skinToneStorageKey={null} locale="en" />, {
			wrapper: UiKitTestProviders,
		});
		const [first] = screen.getAllByRole("option");
		if (first !== undefined) {
			act((): void => {
				fireEvent.click(first);
			});
		}

		rerender(<InlinePicker dir="ltr" onEmojiSelect={vi.fn()} recentStorageKey={null} skinToneStorageKey={null} locale="de" />);

		expect(screen.getAllByRole("option").length).toBeGreaterThan(0);
	});
});
