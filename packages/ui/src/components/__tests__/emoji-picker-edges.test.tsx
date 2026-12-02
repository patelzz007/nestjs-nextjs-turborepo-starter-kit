// @vitest-environment jsdom
// The emoji picker at its edges. A part outside a picker says so; `renderEmoji` draws every glyph. A section taller than
// a row renders each of its rows. A mouse press on an emoji with no search to keep focus in focuses the grid. A load
// that fails with something other than an Error still shows the error state; `filter` hides emojis. A full multiple
// picker refuses another pick. Arrows from a search with no grid still move the highlight; a category jump without a
// search keeps the query alone; a scroll with no keyboard highlight changes nothing. The trigger names its value by the
// glyph before the data loads. Shift+Tab inside the popup moves on by itself away from the first stop, and the
// consumer's own handled key on the search is left alone. The search's clear button empties the query. A picked skin
// tone applies and focus stays on its button once the menu closes. Flags are dropped where they draw as letters. The preview shows an emoji's chosen skin tone, and
// leaves the shortcode out for an emoji that has none.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	EmojiPicker,
	EmojiPickerCategories,
	EmojiPickerContent,
	EmojiPickerList,
	EmojiPickerPanel,
	EmojiPickerPreview,
	EmojiPickerSearch,
	EmojiPickerSkinTone,
	EmojiPickerTrigger,
	type EmojiPickerData,
	type EmojiPickerEmoji,
} from "../emoji-picker";
import { filterUnicode } from "../emoji-picker-state";
import { resetEmojiPickerDataCache } from "@workspace/ui/lib/emoji-picker/data";

const SKINS = ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"];
const DARK_SKIN_TONE = 5;
const SCROLLED_PX = 120;
const FLAG_EU: EmojiPickerEmoji = { id: "1F1EA-1F1FA", emoji: "\u{1F1EA}\u{1F1FA}", label: "flag: European Union", tags: [], shortcodes: [], category: "flags", version: 2 };

const DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F602", emoji: "😂", label: "face with tears of joy", tags: ["laugh"], shortcodes: ["joy"], category: "smileys", version: 0.6 },
		{ id: "1F642", emoji: "🙂", label: "slightly smiling face", tags: ["smile"], shortcodes: [], category: "smileys", version: 1 },
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: SKINS, skinVersion: 1 },
		{ id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet"], shortcodes: ["cat"], category: "nature", version: 0.6 },
	],
};

type PickerProps = Partial<React.ComponentProps<typeof EmojiPicker>>;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	window.localStorage.clear();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	resetEmojiPickerDataCache();
	window.localStorage.clear();
});

function renderInline(props: PickerProps = {}, children: React.ReactNode = <EmojiPickerList />): void {
	render(
		<EmojiPicker data={DATA} emojiVersion={16} columns={2} recentStorageKey={null} skinToneStorageKey={null} {...props}>
			<EmojiPickerPanel>{children}</EmojiPickerPanel>
		</EmojiPicker>,
		{ wrapper: UiKitTestProviders },
	);
}

function emoji(name: string): HTMLElement {
	return screen.getByRole("option", { name: new RegExp(name, "iu") });
}

function renderEmojiInBold(item: EmojiPickerEmoji, value: string): React.ReactNode {
	return <b data-emoji={item.id}>{value}</b>;
}

function withoutLaughter(item: EmojiPickerEmoji): boolean {
	return item.id !== "1F602";
}

function noAnimations(): Animation[] {
	return [];
}

function preventKeys(event: React.KeyboardEvent<HTMLInputElement>): void {
	event.preventDefault();
}

describe("EmojiPicker parts and drawing", () => {
	it("refuses a part outside a picker", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);

		expect((): void => {
			render(<EmojiPickerList />);
		}).toThrow("EmojiPickerList must be used within an EmojiPicker");
	});

	it("draws every glyph through renderEmoji, and renders each row of a section taller than one", (): void => {
		renderInline({ renderEmoji: renderEmojiInBold });

		expect(document.querySelectorAll("b[data-emoji]").length).toBe(DATA.emojis.length);
		const smileys = document.querySelector('[data-slot="emoji-picker-section"][data-section="smileys"]');
		expect(smileys?.querySelectorAll('[role="presentation"]').length).toBe(2);
	});

	it("shows the error state for a load that fails with something other than an Error", async (): Promise<void> => {
		vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockRejectedValue("offline"));
		render(
			<EmojiPicker dataUrl="https://cdn.example.com/emojibase" recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);

		expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy();
	});

	it("drops flags where flags draw as letters, keeping everything else the filter allows", (): void => {
		const data: EmojiPickerData = { ...DATA, emojis: [...DATA.emojis, FLAG_EU] };
		const drawable = filterUnicode(data, { version: Number.POSITIVE_INFINITY, flags: false }, withoutLaughter);

		expect(drawable.map((item) => item.id)).toStrictEqual(["1F600", "1F642", "1F44D", "1F431"]);
		expect(filterUnicode(null, { version: Number.POSITIVE_INFINITY, flags: true }, undefined)).toStrictEqual([]);
	});

	it("hides what the filter refuses", (): void => {
		renderInline({ filter: withoutLaughter });

		expect(screen.queryByRole("option", { name: /tears of joy/iu })).toBeNull();
		expect(emoji("grinning face")).toBeTruthy();
	});
});

describe("EmojiPicker focus and keys", () => {
	it("focuses the grid for a mouse press when there is no search", (): void => {
		renderInline();
		act((): void => {
			fireEvent.pointerDown(emoji("cat face"), { pointerType: "mouse" });
		});

		expect(document.activeElement).toBe(screen.getByRole("listbox"));
	});

	it("refuses another pick once a multiple picker is full", (): void => {
		const onValueChange = vi.fn<(values: string[]) => void>();
		renderInline({ multiple: true, max: 1, defaultValue: ["😀"], onValueChange });
		const list = screen.getByRole("listbox");
		act((): void => {
			list.focus();
		});
		act((): void => {
			fireEvent.keyDown(list, { key: "ArrowRight" });
		});
		act((): void => {
			fireEvent.keyDown(list, { key: "Enter" });
		});

		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("moves the highlight from a search with no grid", (): void => {
		renderInline({}, <EmojiPickerSearch />);
		const search = screen.getByRole("combobox");
		act((): void => {
			fireEvent.keyDown(search, { key: "ArrowDown" });
		});

		expect(search.getAttribute("aria-activedescendant")).not.toBeNull();
	});

	it("jumps to a category without touching an empty query, and a scroll without a keyboard highlight changes nothing", (): void => {
		renderInline(
			{},
			<>
				<EmojiPickerSearch />
				<EmojiPickerCategories />
				<EmojiPickerList />
			</>,
		);
		const [, second] = screen.getAllByRole("tab");
		act((): void => {
			second?.click();
		});
		expect(screen.getByRole("combobox")).toHaveProperty("value", "");

		// The reader's own scroll (away from where the grid put itself) lets go of a keyboard highlight it does not have.
		const list = screen.getByRole("listbox");
		act((): void => {
			list.scrollTop = SCROLLED_PX;
			fireEvent.scroll(list);
		});
		expect(list.hasAttribute("data-keyboard")).toBe(false);
	});

	it("holds a category jump made during a controlled search until the owner clears the query", (): void => {
		const onQueryChange = vi.fn<(query: string) => void>();
		function Picker({ query }: { readonly query: string }): React.JSX.Element {
			return (
				<EmojiPicker data={DATA} emojiVersion={16} columns={2} recentStorageKey={null} skinToneStorageKey={null} query={query} onQueryChange={onQueryChange}>
					<EmojiPickerPanel>
						<EmojiPickerCategories />
						<EmojiPickerList />
					</EmojiPickerPanel>
				</EmojiPicker>
			);
		}
		const { rerender } = render(<Picker query="cat" />, { wrapper: UiKitTestProviders });
		const list = screen.getByRole("listbox");
		const scrolledTo = vi.fn<(top: number) => void>();
		Object.defineProperty(list, "scrollTop", { configurable: true, get: (): number => 0, set: scrolledTo });
		const [, second] = screen.getAllByRole("tab");

		act((): void => {
			second?.click();
		});
		// Asked to clear the search, but the owner has not yet: only the results are laid out, so the jump waits.
		expect(onQueryChange).toHaveBeenLastCalledWith("");
		expect(scrolledTo).not.toHaveBeenCalled();

		rerender(<Picker query="" />);
		expect(scrolledTo).toHaveBeenCalled();
	});

	it("leaves the search alone for a key the consumer handled, and empties the query with its clear button", (): void => {
		renderInline(
			{},
			<>
				<EmojiPickerSearch onKeyDown={preventKeys} />
				<EmojiPickerList />
			</>,
		);
		const search = screen.getByRole("combobox");
		act((): void => {
			fireEvent.change(search, { target: { value: "face" } });
		});
		const highlighted = search.getAttribute("aria-activedescendant");
		act((): void => {
			fireEvent.keyDown(search, { key: "ArrowRight" });
		});
		expect(search.getAttribute("aria-activedescendant")).toBe(highlighted);

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
		});
		expect(search).toHaveProperty("value", "");
		expect(document.activeElement).toBe(search);
	});
});

describe("EmojiPicker popup and preview", () => {
	it("names the trigger's value by its glyph before the data loads", (): void => {
		render(
			<EmojiPicker value="😀" recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerTrigger />
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByRole("button").getAttribute("aria-label")).toBe("Add emoji: 😀");
	});

	it("leaves Shift+Tab alone away from the first stop in the popup", (): void => {
		render(
			<EmojiPicker data={DATA} defaultOpen recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerTrigger />
				<EmojiPickerContent>
					<EmojiPickerSearch />
					<EmojiPickerList />
				</EmojiPickerContent>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const list = screen.getByRole("listbox");
		list.focus();

		expect(fireEvent.keyDown(list, { key: "Tab", shiftKey: true })).toBe(true);
	});

	it("applies a picked skin tone and keeps focus on its button once the menu closes", async (): Promise<void> => {
		Object.defineProperty(HTMLElement.prototype, "getAnimations", { configurable: true, value: noAnimations });
		renderInline({}, <EmojiPickerSkinTone />);
		const toneButton = screen.getByRole("button", { name: /skin tone/iu });
		act((): void => {
			fireEvent.click(toneButton);
		});
		const option = await screen.findByRole("menuitemradio", { name: "Dark" });
		act((): void => {
			fireEvent.click(option);
		});
		await waitFor((): void => {
			expect(screen.queryByRole("menu")).toBeNull();
		});

		expect(toneButton.getAttribute("aria-label")).toBe("Skin tone: Dark");
		await waitFor((): void => {
			expect(document.activeElement).toBe(toneButton);
		});
		Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
	});

	it("previews the chosen skin tone, and leaves out a shortcode the emoji does not have", (): void => {
		renderInline(
			{ defaultSkinTone: DARK_SKIN_TONE },
			<>
				<EmojiPickerList />
				<EmojiPickerPreview />
			</>,
		);
		act((): void => {
			fireEvent.pointerMove(emoji("thumbs up"));
		});
		const preview = document.querySelector('[data-slot="emoji-picker-preview"]');
		expect(preview?.textContent).toContain("👍🏿");

		act((): void => {
			fireEvent.pointerMove(emoji("slightly smiling face"));
		});
		expect(preview?.textContent).not.toContain(":");
	});
});
