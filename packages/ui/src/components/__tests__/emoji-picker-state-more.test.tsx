// @vitest-environment jsdom
// More of the emoji picker's state. A data load that fails reports its own error, and a load that settles after its hook has gone changes nothing. The server renders full support and no
// stored values. With the emoji version left to the browser, what it can draw decides. Data in another language
// names its own categories. A skin a browser cannot draw falls back to the plain emoji. Recents can keep their pick
// order. Before data arrives, only the built-in categories show as tabs. Up from the top row hands the arrows back
// to the search, and Left in the search stays with the caret. The picker's API can clear the value, and cannot open
// a disabled picker.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	EmojiPicker,
	EmojiPickerCategories,
	EmojiPickerList,
	EmojiPickerPanel,
	EmojiPickerSearch,
	useEmojiPicker,
	useEmojiPickerData,
	type EmojiPickerData,
} from "../emoji-picker";
import { loadEmojiPickerData, resetEmojiPickerDataCache } from "@workspace/ui/lib/emoji-picker/data";

const DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 },
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"] },
		{ id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet"], shortcodes: ["cat"], category: "nature", version: 0.6 },
	],
};
const GERMAN_SMILEYS = "Smileys auf Deutsch";
const GERMAN_DATA: EmojiPickerData = { ...DATA, locale: "de", categories: { smileys: GERMAN_SMILEYS } };
const NEWER_SKINS_VERSION = 20;
const NEWER_SKINS_DATA: EmojiPickerData = {
	...DATA,
	emojis: [
		{ id: "1F44D", emoji: "👍", label: "thumbs up", tags: ["yes"], shortcodes: ["+1"], category: "people", version: 0.6, skins: ["👍🏻"], skinVersion: NEWER_SKINS_VERSION },
	],
};
const DATA_URL = "https://emoji.example/data";
const SUPPORTED_VERSION = 16;
const FIRST_TONE = 1;
const ONE_BUILT_IN_TAB = 1;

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

function key(target: HTMLElement, name: string): void {
	act((): void => {
		fireEvent.keyDown(target, { key: name });
	});
}

function ApiButtons(): React.JSX.Element {
	const { clear, setOpen } = useEmojiPicker();
	const openPicker = React.useCallback((): void => {
		setOpen(true);
	}, [setOpen]);
	return (
		<>
			<button type="button" onClick={clear}>
				Clear value
			</button>
			<button type="button" onClick={openPicker}>
				Open picker
			</button>
		</>
	);
}

describe("useEmojiPickerData loads", () => {
	it("reports the load's own error", async (): Promise<void> => {
		vi.stubGlobal(
			"fetch",
			vi.fn((): Promise<Response> => Promise.reject(new Error("offline"))),
		);
		const { result } = renderHook(() => useEmojiPickerData({ url: DATA_URL }));
		await waitFor((): void => {
			expect(result.current.status).toBe("error");
		});
		expect(result.current.error?.message).toBe("offline");
	});

	it("changes nothing when a load settles after the hook has gone", async (): Promise<void> => {
		vi.stubGlobal(
			"fetch",
			vi.fn((): Promise<Response> => Promise.reject(new Error("offline"))),
		);
		const failing = renderHook(() => useEmojiPickerData({ url: DATA_URL }));
		failing.unmount();
		await expect(loadEmojiPickerData({ url: DATA_URL })).rejects.toThrow("offline");

		const loading = renderHook(() => useEmojiPickerData());
		loading.unmount();
		const loaded = await loadEmojiPickerData();
		expect(loaded.emojis.length).toBeGreaterThan(0);
	});
});

describe("the emoji picker's render", () => {
	it("renders full support and nothing stored on the server", (): void => {
		window.localStorage.setItem("emoji-recent", JSON.stringify([{ id: "1F431", count: 1 }]));
		const markup = renderToString(
			<UiKitTestProviders>
				<EmojiPicker data={DATA} recentStorageKey="emoji-recent" skinToneStorageKey="emoji-tone">
					<EmojiPickerPanel>
						<EmojiPickerList />
					</EmojiPickerPanel>
				</EmojiPicker>
			</UiKitTestProviders>,
		);
		expect(markup).toContain('role="listbox"');
		expect(markup).not.toContain("cat face");
	});

	it("lets the browser decide the emoji version, and names categories from data in another language", (): void => {
		render(
			<EmojiPicker data={GERMAN_DATA} columns="auto" recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerCategories />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(option("grinning face")).toBeTruthy();
		expect(screen.getByRole("tab", { name: GERMAN_SMILEYS })).toBeTruthy();
	});

	it("picks the plain emoji when the browser cannot draw its skins", (): void => {
		const onEmojiSelect = vi.fn<(selection: { readonly value: string }) => void>();
		render(
			<EmojiPicker
				data={NEWER_SKINS_DATA}
				emojiVersion={SUPPORTED_VERSION}
				defaultSkinTone={FIRST_TONE}
				recentStorageKey={null}
				skinToneStorageKey={null}
				onEmojiSelect={onEmojiSelect}>
				<EmojiPickerPanel>
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(option("thumbs up"));
		});
		expect(onEmojiSelect.mock.lastCall?.at(0)?.value).toBe("👍");
	});

	it("keeps recents in pick order when asked", (): void => {
		render(
			<EmojiPicker
				data={DATA}
				emojiVersion={SUPPORTED_VERSION}
				recentMode="recent"
				defaultRecent={[
					{ id: "1F431", count: 1 },
					{ id: "1F600", count: 9 },
				]}
				recentStorageKey={null}
				skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const names = screen.getAllByRole("option").map((cell: HTMLElement): string => cell.getAttribute("aria-label") ?? "");
		expect(names.findIndex((name: string): boolean => /cat face/iu.test(name))).toBeLessThan(names.findIndex((name: string): boolean => /grinning face/iu.test(name)));
	});

	it("shows only the built-in categories as tabs before data arrives", (): void => {
		vi.stubGlobal(
			"fetch",
			vi.fn((): Promise<Response> => new Promise<Response>((): void => undefined)),
		);
		render(
			<EmojiPicker dataUrl={DATA_URL} defaultOpen categories={["smileys", "team"]} recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerCategories />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getAllByRole("tab")).toHaveLength(ONE_BUILT_IN_TAB);
	});
});

describe("the emoji picker's arrows and API", () => {
	it("hands the arrows back to the search from the top row, and leaves Left with the caret", (): void => {
		render(
			<EmojiPicker data={DATA} emojiVersion={SUPPORTED_VERSION} columns={2} recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerSearch />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const search = screen.getByRole("combobox");
		key(search, "ArrowLeft");
		expect(search.getAttribute("aria-activedescendant")).toBeFalsy();
		key(search, "ArrowDown");
		expect(search.getAttribute("aria-activedescendant")).toBeTruthy();
		key(search, "ArrowUp");
		expect(search.getAttribute("aria-activedescendant")).toBeFalsy();

		const grid = screen.getByRole("listbox");
		act((): void => {
			fireEvent.scroll(grid);
		});
		key(grid, "ArrowUp");
		expect(grid.getAttribute("aria-activedescendant")).toBeTruthy();
	});

	it("clears the value through the API, and will not open a disabled picker", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		render(
			<EmojiPicker data={DATA} emojiVersion={SUPPORTED_VERSION} defaultValue="😀" onValueChange={onValueChange} recentStorageKey={null} skinToneStorageKey={null}>
				<ApiButtons />
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear value" }));
		});
		expect(onValueChange).toHaveBeenCalledWith(null);
		cleanup();

		render(
			<EmojiPicker data={DATA} emojiVersion={SUPPORTED_VERSION} disabled onOpenChange={onOpenChange} name="reaction" recentStorageKey={null} skinToneStorageKey={null}>
				<ApiButtons />
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Open picker" }));
		});
		expect(onOpenChange).not.toHaveBeenCalled();
		const field = document.querySelector<HTMLInputElement>('input[name="reaction"]');
		if (field === null) {
			throw new Error("no form field");
		}
		fireEvent.change(field, { target: { value: "🐱" } });
		expect(onValueChange).toHaveBeenCalledTimes(1);
	});
});
