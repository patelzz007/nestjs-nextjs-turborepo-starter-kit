// The bundled emoji data when its files misbehave. A locale whose emoji file is missing fails with a data error; a
// shortcode file whose loader throws is left out and the rest still loads.
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as BundledData from "../bundled-data";
import { EmojiPickerDataError, loadEmojiPickerData, resetEmojiPickerDataCache } from "../data";

const loaders = vi.hoisted(() => ({
	data: vi.fn<typeof BundledData.loadBundledEmojiData>(),
	shortcodes: vi.fn<typeof BundledData.loadBundledEmojiShortcodes>(),
}));

vi.mock("@workspace/ui/lib/emoji-picker/bundled-data", async (importOriginal: () => Promise<typeof BundledData>): Promise<typeof BundledData> => {
	const actual = await importOriginal();
	loaders.data.mockImplementation(actual.loadBundledEmojiData);
	loaders.shortcodes.mockImplementation(actual.loadBundledEmojiShortcodes);
	return { ...actual, loadBundledEmojiData: loaders.data, loadBundledEmojiShortcodes: loaders.shortcodes };
});

afterEach((): void => {
	resetEmojiPickerDataCache();
});

describe("bundled emoji data that misbehaves", () => {
	it("fails with a data error when a locale's emoji file is missing", async (): Promise<void> => {
		loaders.data.mockResolvedValueOnce(undefined);

		await expect(loadEmojiPickerData({ locale: "de" })).rejects.toThrow(new EmojiPickerDataError("No bundled emoji data for locale: de"));
	});

	it("leaves out a shortcode file whose loader throws, and still loads the emoji", async (): Promise<void> => {
		loaders.shortcodes.mockRejectedValueOnce(new Error("chunk failed to load"));

		const data = await loadEmojiPickerData({ locale: "en", shortcodes: ["cldr"] });

		expect(data.emojis.length).toBeGreaterThan(0);
		expect(data.emojis.every((emoji) => emoji.shortcodes.length === 0)).toBe(true);
	});
});
