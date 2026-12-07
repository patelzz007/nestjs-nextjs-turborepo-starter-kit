import type { EmojiPickerCustomEmoji, EmojiPickerEmoji } from "./data";

// Value comparison and search live once in `@workspace/ui-kit-logic` (plan item F-05), shared with the native kit;
// they are re-exported here so the web picker's imports stay as they were. Only the web-specific pieces below remain.
export { bareEmojiValue, findEmoji, foldSearchText, getEmojiValue, isEmojiValue, searchEmojis, type SearchEmojisOptions } from "@workspace/ui-kit-logic";

/** The category a custom emoji lands in when it names none. */
export const EMOJI_PICKER_CUSTOM_CATEGORY = "custom";

/**
 * A custom emoji as picker data: no native glyph, its id as the shortcode unless it names some.
 *
 * **Where to use:** the web picker's data loading (the native kit has its own, without a `version`).
 * **Design:** a pure adapter from the public custom-emoji shape to the picker's emoji (SRP).
 */
export function normalizeCustomEmoji(emoji: EmojiPickerCustomEmoji): EmojiPickerEmoji {
	return {
		id: emoji.id,
		emoji: "",
		label: emoji.label,
		tags: emoji.tags ?? [],
		shortcodes: emoji.shortcodes !== undefined && emoji.shortcodes.length > 0 ? emoji.shortcodes : [emoji.id],
		category: emoji.category ?? EMOJI_PICKER_CUSTOM_CATEGORY,
		version: 0,
		src: emoji.src,
	};
}

/* Country flags (two regional indicators) and subdivision flags (black flag
   plus tag characters): what Windows draws as letters. */
const REGIONAL_FLAG = /^(?:[\u{1F1E6}-\u{1F1FF}]{2}|\u{1F3F4}[\u{E0060}-\u{E007F}]+)$/u;

/** Whether the text is a country or subdivision flag (the web picker swaps them for images on Windows). */
export function isRegionalFlag(text: string): boolean {
	return REGIONAL_FLAG.test(text);
}
