// Every bundled emojibase-data file the picker can ask for really ships: each locale's emoji and category names,
// its shortcode sets where emojibase has them, and the English-only GitHub and iamcal sets.
import { describe, expect, it } from "vitest";

import { EmojiPickerBundledLocaleSchema, loadBundledEmojiData, loadBundledEmojiMessages, loadBundledEmojiShortcodes, type EmojiPickerBundledLocale } from "../bundled-data";

const LOCALES = EmojiPickerBundledLocaleSchema.options;

describe("bundled emoji data", () => {
	it.each(LOCALES)("ships %s's emoji and category names", async (locale: EmojiPickerBundledLocale) => {
		await expect(loadBundledEmojiData(locale)).resolves.toBeDefined();
		await expect(loadBundledEmojiMessages(locale)).resolves.toBeDefined();
	});

	it.each(LOCALES)("loads %s's CLDR and emojibase shortcodes where emojibase has them", async (locale: EmojiPickerBundledLocale) => {
		const sets = await Promise.all([loadBundledEmojiShortcodes(locale, "cldr"), loadBundledEmojiShortcodes(locale, "emojibase")]);

		expect(sets.some((set) => set !== undefined)).toBe(true);
	});

	it("loads GitHub's and iamcal's shortcodes in English whatever the locale", async () => {
		await expect(loadBundledEmojiShortcodes("ja", "github")).resolves.toBeDefined();
		await expect(loadBundledEmojiShortcodes("ja", "iamcal")).resolves.toBeDefined();
	});
});
