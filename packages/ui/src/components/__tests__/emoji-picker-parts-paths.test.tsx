// @vitest-environment jsdom
// The emoji picker's parts on their less travelled paths. `useEmojiPicker().select` picks like a press. A value part
// draws the value it is given over the picker's, and its placeholder for none. A trigger named by `aria-labelledby`
// takes no name of its own. In the popover, Tab wraps from the last stop to the first and Shift+Tab back, a Tab with a
// modifier is the browser's, and focus returns to the trigger after a pick. Inline, Escape clears a search.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	EmojiPicker,
	EmojiPickerContent,
	EmojiPickerList,
	EmojiPickerPanel,
	EmojiPickerSearch,
	EmojiPickerTrigger,
	EmojiPickerValue,
	useEmojiPicker,
	type EmojiPickerData,
} from "../emoji-picker";
import { resetEmojiPickerDataCache } from "@workspace/ui/lib/emoji-picker/data";

const DATA: EmojiPickerData = {
	locale: "en",
	categories: {},
	emojis: [
		{ id: "1F600", emoji: "😀", label: "grinning face", tags: ["face"], shortcodes: ["grinning"], category: "smileys", version: 1 },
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

function PickFirst(): React.JSX.Element {
	const api = useEmojiPicker();
	const handleClick = React.useCallback((): void => {
		const [first] = api.emojis;
		if (first !== undefined) {
			api.select(first);
		}
	}, [api]);
	return (
		<button type="button" onClick={handleClick}>
			Pick first
		</button>
	);
}

function press(target: Element, key: string, init: Omit<KeyboardEventInit, "key"> = {}): KeyboardEvent {
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
	act((): void => {
		target.dispatchEvent(event);
	});
	return event;
}

describe("emoji picker parts", () => {
	it("picks through the hook, and draws a given value or the placeholder", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<EmojiPicker data={DATA} emojiVersion={16} recentStorageKey={null} skinToneStorageKey={null} onValueChange={onValueChange}>
				<EmojiPickerValue data-testid="given" value="🐱" />
				<EmojiPickerValue data-testid="empty" placeholder="None yet" />
				<PickFirst />
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByTestId("given").textContent).toBe("🐱");
		expect(screen.getByTestId("empty").textContent).toBe("None yet");
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Pick first" }));
		});
		expect(onValueChange).toHaveBeenCalledWith("😀");
	});

	it("clears an inline search with Escape", (): void => {
		render(
			<EmojiPicker data={DATA} emojiVersion={16} recentStorageKey={null} skinToneStorageKey={null}>
				<EmojiPickerPanel>
					<EmojiPickerSearch />
					<EmojiPickerList />
				</EmojiPickerPanel>
			</EmojiPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const search = screen.getByRole("combobox");
		act((): void => {
			fireEvent.change(search, { target: { value: "cat" } });
		});
		expect(press(search, "Escape").defaultPrevented).toBe(true);
		expect(search).toHaveProperty("value", "");
	});

	it("wraps Tab inside the popover, leaves a modified Tab alone, and hands focus back to a labelled trigger after a pick", async (): Promise<void> => {
		render(
			<>
				<span id="picker-label">Reaction</span>
				<EmojiPicker data={DATA} emojiVersion={16} recentStorageKey={null} skinToneStorageKey={null} aria-labelledby="picker-label">
					<EmojiPickerTrigger />
					<EmojiPickerContent>
						<EmojiPickerPanel>
							<EmojiPickerSearch />
							<EmojiPickerList />
						</EmojiPickerPanel>
					</EmojiPickerContent>
				</EmojiPicker>
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const trigger = document.querySelector<HTMLElement>("[data-slot=emoji-picker-trigger]");
		if (trigger === null) {
			throw new Error("no trigger");
		}
		expect(trigger.hasAttribute("aria-label")).toBe(false);
		act((): void => {
			fireEvent.click(trigger);
		});
		const search = await screen.findByRole("combobox");
		const list = screen.getByRole("listbox");

		act((): void => {
			list.focus();
		});
		expect(press(list, "Tab").defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(search);
		expect(press(search, "Tab", { shiftKey: true }).defaultPrevented).toBe(true);
		expect(document.activeElement).toBe(list);
		expect(press(list, "Tab", { ctrlKey: true }).defaultPrevented).toBe(false);

		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /cat face/iu }));
		});
		await waitFor((): void => {
			expect(document.activeElement).toBe(trigger);
		});
	});
});
