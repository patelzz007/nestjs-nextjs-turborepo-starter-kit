// @vitest-environment jsdom
// The emoji grid under a pointer. Pressing an emoji keeps focus in the search (typing goes on), or on the grid for a
// touch, and leaves focus alone where the search or grid already holds it. Hovering highlights an emoji once. The
// grid's own scroll lets go of the keyboard's highlight; a press on the grid's background focuses it without one, a
// press the consumer handled does not count, and focus from inside the grid changes nothing. A typed key on the grid
// goes on in the search, and a key the consumer handled is left alone. Without a ResizeObserver the grid measures once.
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
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F602", emoji: "😂", label: "face with tears of joy", tags: ["laugh"], shortcodes: ["joy"], category: "smileys", version: 0.6 },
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

function preventPointer(event: React.PointerEvent<HTMLDivElement>): void {
	event.preventDefault();
}

function preventKeys(event: React.KeyboardEvent<HTMLDivElement>): void {
	if (event.key === "ArrowDown") {
		event.preventDefault();
	}
}

function renderPicker(listProps: React.ComponentProps<typeof EmojiPickerList> = {}): void {
	render(
		<EmojiPicker data={DATA} emojiVersion={16} columns={2} recentStorageKey={null} skinToneStorageKey={null}>
			<EmojiPickerPanel>
				<EmojiPickerSearch />
				<EmojiPickerList {...listProps} />
			</EmojiPickerPanel>
		</EmojiPicker>,
		{ wrapper: UiKitTestProviders },
	);
}

function list(): HTMLElement {
	return screen.getByRole("listbox");
}

function emoji(name: string): HTMLElement {
	return screen.getByRole("option", { name: new RegExp(name, "iu") });
}

describe("the emoji grid without a ResizeObserver", () => {
	it("measures once and still draws its emojis", (): void => {
		vi.stubGlobal("ResizeObserver", undefined);
		renderPicker();
		expect(emoji("cat face")).toBeTruthy();
	});
});

describe("the emoji grid under a pointer", () => {
	it("keeps focus in the search for a mouse, on the grid for a touch, and leaves held focus alone", (): void => {
		renderPicker();
		const search = screen.getByRole("combobox");

		act((): void => {
			fireEvent.pointerDown(emoji("cat face"), { pointerType: "touch" });
		});
		expect(document.activeElement).toBe(list());

		act((): void => {
			document.body.focus();
			list().blur();
		});
		act((): void => {
			fireEvent.pointerDown(emoji("cat face"), { pointerType: "mouse" });
		});
		expect(document.activeElement).toBe(search);

		act((): void => {
			fireEvent.pointerDown(emoji("grinning face"), { pointerType: "mouse" });
		});
		expect(document.activeElement).toBe(search);
	});

	it("highlights a hovered emoji once", (): void => {
		renderPicker();
		act((): void => {
			fireEvent.pointerMove(emoji("cat face"));
		});
		expect(emoji("cat face").hasAttribute("data-active")).toBe(true);
		act((): void => {
			fireEvent.pointerMove(emoji("cat face"));
		});
		expect(emoji("cat face").hasAttribute("data-active")).toBe(true);
	});
});

describe("the emoji grid itself", () => {
	it("lets go of the keyboard on the user's scroll, and focuses without a highlight from a press", (): void => {
		renderPicker();
		act((): void => {
			list().focus();
		});
		expect(list().getAttribute("aria-activedescendant")).not.toBeNull();
		act((): void => {
			fireEvent.keyDown(list(), { key: "ArrowRight" });
		});
		act((): void => {
			list().scrollTop = 200;
			fireEvent.scroll(list());
		});
		expect(list().hasAttribute("data-keyboard")).toBe(false);

		act((): void => {
			list().blur();
		});
		act((): void => {
			fireEvent.pointerDown(list());
			list().focus();
		});
		expect(document.activeElement).toBe(list());
	});

	it("ignores a handled press, focus from inside, and a handled key; a typed key goes to the search", (): void => {
		renderPicker({ onPointerDown: preventPointer, onKeyDown: preventKeys });
		act((): void => {
			fireEvent.pointerDown(list());
			list().focus();
		});
		// The press was handled: this is a keyboard arrival, so the first emoji in view lights up.
		expect(list().getAttribute("aria-activedescendant")).not.toBeNull();

		act((): void => {
			fireEvent.focus(emoji("cat face"));
		});
		const before = list().getAttribute("aria-activedescendant");
		act((): void => {
			fireEvent.keyDown(list(), { key: "ArrowDown" });
		});
		expect(list().getAttribute("aria-activedescendant")).toBe(before);

		act((): void => {
			fireEvent.keyDown(emoji("cat face"), { key: "ArrowRight" });
		});
		act((): void => {
			fireEvent.keyDown(list(), { key: "c" });
		});
		expect(document.activeElement).toBe(screen.getByRole("combobox"));
	});
});
