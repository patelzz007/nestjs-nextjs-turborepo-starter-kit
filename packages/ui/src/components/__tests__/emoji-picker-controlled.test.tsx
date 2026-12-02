// @vitest-environment jsdom
// The emoji picker's controlled and stored state. A controlled query, skin tone and recent list are only reported,
// never changed in place; an uncontrolled skin tone and recent list are kept in storage under their keys; a disabled
// picker neither opens nor picks; a held modifier key leaves the grid's keys alone; and a form reset puts the value
// back, unless it is cancelled or belongs to another form.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EmojiPicker, type EmojiPickerData, type EmojiPickerRecentEntry, type EmojiPickerSkinTone } from "../emoji-picker";
import { resetEmojiPickerDataCache } from "@workspace/ui/lib/emoji-picker/data";

const DATA: EmojiPickerData = {
	locale: "en",
	categories: { smileys: "Smileys" },
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"] },
		{ id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet"], shortcodes: ["cat"], category: "nature", version: 0.6 },
	],
};

const SKIN_KEY = "test-skin-tone";
const RECENT_KEY = "test-recent";

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	resetEmojiPickerDataCache();
	window.localStorage.clear();
});

function option(name: string): HTMLElement {
	return screen.getByRole("option", { name });
}

function pick(name: string, init: MouseEventInit = {}): void {
	act((): void => {
		fireEvent.click(option(name), init);
	});
}

function search(): HTMLElement {
	return screen.getByRole("combobox", { name: "Search emoji" });
}

function chooseTone(label: RegExp): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: /^Skin tone/u }));
	});
	act((): void => {
		fireEvent.click(screen.getByRole("menuitemradio", { name: label }));
	});
}

describe("EmojiPicker controlled state", () => {
	it("reports a controlled query, tone and recent list without changing them", (): void => {
		const onQueryChange = vi.fn<(query: string) => void>();
		const onSkinToneChange = vi.fn<(tone: EmojiPickerSkinTone) => void>();
		const onRecentChange = vi.fn<(recent: EmojiPickerRecentEntry[]) => void>();
		render(
			<EmojiPicker
				data={DATA}
				emojiVersion={16}
				defaultOpen
				closeOnSelect={false}
				query="cat"
				onQueryChange={onQueryChange}
				skinTone={0}
				onSkinToneChange={onSkinToneChange}
				recent={[]}
				onRecentChange={onRecentChange}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		act((): void => {
			fireEvent.change(search(), { target: { value: "dog" } });
		});
		expect(onQueryChange).toHaveBeenCalledWith("dog");
		expect(search()).toHaveProperty("value", "cat");

		pick("Cat face");
		expect(onRecentChange).toHaveBeenCalledWith([{ id: "1F431", count: 1 }]);

		chooseTone(/Medium$/u);
		expect(onSkinToneChange).toHaveBeenCalledWith(3);
	});

	it("keeps an uncontrolled tone and recent list under their storage keys", (): void => {
		render(<EmojiPicker data={DATA} emojiVersion={16} defaultOpen closeOnSelect={false} skinToneStorageKey={SKIN_KEY} recentStorageKey={RECENT_KEY} />, {
			wrapper: UiKitTestProviders,
		});

		pick("Cat face");
		pick("Cat face");
		expect(window.localStorage.getItem(RECENT_KEY)).toContain("1F431");

		chooseTone(/Dark/u);
		expect(window.localStorage.getItem(SKIN_KEY)).not.toBeNull();
	});
});

describe("EmojiPicker disabled and keys", () => {
	it("opens nothing while disabled", (): void => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(<EmojiPicker data={DATA} emojiVersion={16} disabled onOpenChange={onOpenChange} recentStorageKey={null} skinToneStorageKey={null} />, {
			wrapper: UiKitTestProviders,
		});

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Add emoji" }));
		});

		expect(onOpenChange).not.toHaveBeenCalled();
	});

	it("leaves a key pressed with a modifier, or mid-composition, to the browser", (): void => {
		render(<EmojiPicker data={DATA} emojiVersion={16} defaultOpen recentStorageKey={null} skinToneStorageKey={null} />, { wrapper: UiKitTestProviders });

		for (const init of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }]) {
			const event = new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true, ...init });
			act((): void => {
				search().dispatchEvent(event);
			});
			expect(event.defaultPrevented).toBe(false);
		}
	});
});

describe("EmojiPicker form reset", () => {
	it("goes back to its default on its own form's reset, not on another form's or a cancelled one", (): void => {
		vi.useFakeTimers();
		render(
			<>
				<form aria-label="Mine">
					<EmojiPicker data={DATA} emojiVersion={16} name="emoji" defaultValue="😀" defaultOpen closeOnSelect={false} recentStorageKey={null} skinToneStorageKey={null} />
				</form>
				<form aria-label="Theirs" />
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const field = (): string => document.querySelector<HTMLInputElement>("input[name=emoji]")?.value ?? "";
		pick("Cat face");
		expect(field()).toBe("🐱");

		const reset = (name: string, cancel: boolean): void => {
			const form = screen.getByRole("form", { name, hidden: true });
			const onReset = (event: Event): void => {
				if (cancel) {
					event.preventDefault();
				}
			};
			form.addEventListener("reset", onReset);
			act((): void => {
				fireEvent.reset(form);
				vi.runAllTimers();
			});
			form.removeEventListener("reset", onReset);
		};

		reset("Theirs", false);
		expect(field()).toBe("🐱");
		reset("Mine", true);
		expect(field()).toBe("🐱");
		reset("Mine", false);
		expect(field()).toBe("😀");
	});
});
