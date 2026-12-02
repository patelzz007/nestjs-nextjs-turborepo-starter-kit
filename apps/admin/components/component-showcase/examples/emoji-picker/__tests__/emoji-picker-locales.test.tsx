// @vitest-environment jsdom
// The localized emoji picker example (c-emoji-picker-8): each language counts results with its own plural rule
// and announces a pick in its own word order, and the language switch ignores a value it has no copy for.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { EmojiPickerData } from "@workspace/ui/lib/emoji-picker/data";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EmojiPicker8Example, LOCALES } from "../emoji-picker-8";

const SAMPLE: EmojiPickerData = {
	locale: "de",
	categories: {},
	emojis: [{ id: "1F600", emoji: "😀", label: "grinsendes Gesicht", tags: ["Gesicht"], shortcodes: ["grinning"], category: "smileys", version: 1 }],
};

vi.mock("@workspace/ui/lib/emoji-picker/data", async (importOriginal: () => Promise<typeof import("@workspace/ui/lib/emoji-picker/data")>) => ({
	...(await importOriginal()),
	loadEmojiPickerData: (): Promise<EmojiPickerData> => Promise.resolve(SAMPLE),
}));

afterEach((): void => {
	cleanup();
});

/** A language's result count, or undefined when that language keeps the picker's English default. */
function resultCount(locale: keyof typeof LOCALES, count: number): string | undefined {
	return LOCALES[locale].i18n?.functions?.formatResultCount?.(count);
}

/** A language's pick announcement, or undefined when that language keeps the picker's English default. */
function selected(locale: keyof typeof LOCALES, label: string): string | undefined {
	return LOCALES[locale].i18n?.functions?.formatSelected?.(label);
}

describe("the localized emoji picker's copy", () => {
	it("counts results with each language's plural rule", () => {
		expect([resultCount("de", 1), resultCount("de", 3)]).toEqual(["1 Emoji gefunden", "3 Emojis gefunden"]);
		expect([resultCount("fr", 1), resultCount("fr", 2)]).toEqual(["1 emoji trouvé", "2 emojis trouvés"]);
		expect(resultCount("ja", 4)).toBe("4件の絵文字");
		expect(resultCount("en", 4)).toBeUndefined();
	});

	it("announces a pick in each language's word order", () => {
		expect(selected("de", "Katze")).toBe("Katze ausgewählt");
		expect(selected("fr", "chat")).toBe("Sélection : chat");
		expect(selected("ja", "猫")).toBe("猫を選択しました");
	});
});

describe("the localized emoji picker's language switch", () => {
	installJsdomUiShims();

	it("switches language, and keeps the current one for a value it has no copy for", () => {
		render(<EmojiPicker8Example />, { wrapper: UiKitTestProviders });
		const select = screen.getByRole("combobox", { name: LOCALES.de.language });

		fireEvent.change(select, { target: { value: "fr" } });
		const french = screen.getByRole("combobox", { name: LOCALES.fr.language });
		expect(french).toHaveProperty("value", "fr");

		fireEvent.change(french, { target: { value: "xx" } });
		expect(screen.getByRole("combobox", { name: LOCALES.fr.language })).toBeTruthy();
	});
});
