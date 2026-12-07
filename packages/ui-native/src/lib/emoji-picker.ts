// The emoji picker's data and search (components/emoji-picker.tsx): the
// phone port of the web kit's lib/emoji-picker (data.ts, search.ts), with the
// same names and ranking. The picker is data-agnostic: an app imports the
// emojibase-data files it wants (`emojibase-data/en/compact.json`, its
// `messages.json` and a shortcode set) and turns them into picker data with
// `emojiPickerDataFromEmojibase`, so a bundle carries only the languages the
// app uses. Every file is parsed with zod first: the picker trusts no JSON.
// Pure, so every case is tested without rendering.

import { z } from "zod";

/* -------------------------------------------------------------------------- */
/*                                    Types                                   */
/* -------------------------------------------------------------------------- */

/** 0 is the default yellow; 1 to 5 run from light to dark. */
export const EMOJI_PICKER_SKIN_TONES: readonly EmojiPickerSkinTone[] = [0, 1, 2, 3, 4, 5];

export const EmojiPickerSkinToneSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);

export type EmojiPickerSkinTone = z.infer<typeof EmojiPickerSkinToneSchema>;

/** The Unicode categories, in their standard order. */
export const EmojiPickerCategorySchema = z.enum(["smileys", "people", "nature", "food", "travel", "activities", "objects", "symbols", "flags"]);

export type EmojiPickerCategory = z.infer<typeof EmojiPickerCategorySchema>;

export const EMOJI_PICKER_CATEGORIES: readonly EmojiPickerCategory[] = EmojiPickerCategorySchema.options;

export interface EmojiPickerEmoji {
	/** The hexcode of a Unicode emoji, like `1F44D`; the given id of a custom one. */
	readonly id: string;
	/** The native emoji at the default tone. Empty for a custom emoji. */
	readonly emoji: string;
	/** Lowercase name in the data's language, like `thumbs up`. */
	readonly label: string;
	/** Search keywords in the data's language. */
	readonly tags: readonly string[];
	/** Without colons, like `+1` and `thumbsup`. */
	readonly shortcodes: readonly string[];
	/** A category key, or a custom category id. */
	readonly category: string;
	/** The five toned forms, light to dark, when the emoji takes a skin tone. */
	readonly skins?: readonly string[] | undefined;
	/** Image URL of a custom emoji. */
	readonly src?: string | undefined;
}

export interface EmojiPickerCustomEmoji {
	readonly id: string;
	readonly label: string;
	/** Image URL. A square image of 64 px or more stays sharp at every size. */
	readonly src: string;
	readonly tags?: readonly string[] | undefined;
	/** Defaults to the id. The first one makes the value: `:partyparrot:`. */
	readonly shortcodes?: readonly string[] | undefined;
	/** A custom category id. Defaults to `custom`. */
	readonly category?: string | undefined;
}

export interface EmojiPickerData {
	readonly locale: string;
	readonly emojis: readonly EmojiPickerEmoji[];
	/** Category names in the data's language. */
	readonly categories: Partial<Record<EmojiPickerCategory, string>>;
}

/** What a pick hands back. */
export interface EmojiPickerSelection {
	/** The native emoji with the skin tone applied, or `:shortcode:` for a custom emoji. */
	readonly value: string;
	readonly emoji: EmojiPickerEmoji;
	readonly skinTone: EmojiPickerSkinTone;
}

/* -------------------------------------------------------------------------- */
/*                        emojibase-data wire schemas                         */
/* -------------------------------------------------------------------------- */

/** A list of strings, or one string; anything else reads as no strings. */
const StringListSchema = z
	.union([
		z.string().transform((value: string): string[] => [value]),
		z.array(z.string().nullable().catch(null)).transform((values: (string | null)[]): string[] => values.filter((value): value is string => value !== null)),
	])
	.catch([]);

const CompactSkinSchema = z.object({ hexcode: z.string(), unicode: z.string() }).nullable().catch(null);

const CompactEmojiSchema = z
	.object({
		label: z.string().catch(""),
		hexcode: z.string(),
		unicode: z.string(),
		tags: StringListSchema.optional(),
		group: z.int().nonnegative().optional(),
		order: z.number().catch(0).optional(),
		skins: z.array(CompactSkinSchema).catch([]).optional(),
	})
	.nullable()
	.catch(null);

/** emojibase's `<locale>/compact.json`. Entries that cannot be read become `null` and are dropped, never trusted. */
export const EmojibaseCompactSchema = z.array(CompactEmojiSchema);

/** emojibase's `<locale>/messages.json`: the category names in that language. */
export const EmojibaseMessagesSchema = z
	.object({
		groups: z.array(z.object({ key: z.string(), message: z.string() }).nullable().catch(null)).catch([]),
	})
	.catch({ groups: [] });

/** emojibase's `<locale>/shortcodes/<preset>.json`: hexcode → one code or several. */
export const EmojibaseShortcodesSchema = z.record(z.string(), StringListSchema).catch({});

/* emojibase group numbers. Group 2 holds the bare tone and hair components. */
const GROUPS: readonly (EmojiPickerCategory | null)[] = ["smileys", "people", null, "nature", "food", "travel", "activities", "objects", "symbols", "flags"];

const MESSAGE_GROUPS: ReadonlyMap<string, EmojiPickerCategory> = new Map<string, EmojiPickerCategory>([
	["smileys-emotion", "smileys"],
	["people-body", "people"],
	["animals-nature", "nature"],
	["food-drink", "food"],
	["travel-places", "travel"],
	["activities", "activities"],
	["objects", "objects"],
	["symbols", "symbols"],
	["flags", "flags"],
]);

/** The skin tone modifiers, light (1) to dark (5), as they end a toned emoji's hexcode. */
const TONE_MODIFIERS: readonly string[] = ["1F3FB", "1F3FC", "1F3FD", "1F3FE", "1F3FF"];

export interface EmojibaseFiles {
	/** The data's language, for capitalizing category names. Default `en`. */
	readonly locale?: string | undefined;
	/** `<locale>/compact.json`. */
	readonly compact: object;
	/** `<locale>/messages.json`: category names. */
	readonly messages?: object | undefined;
	/** Shortcode sets (`en/shortcodes/github.json`): merged, the first set's codes first. */
	readonly shortcodes?: readonly object[] | undefined;
}

/** Upper-cases the first character, in the data's language. */
function capitalize(text: string, locale: string): string {
	return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

function mergeShortcodes(files: readonly object[]): Map<string, string[]> {
	const codes = new Map<string, string[]>();
	files.forEach((file: object): void => {
		Object.entries(EmojibaseShortcodesSchema.parse(file)).forEach(([hexcode, value]: [string, string[]]): void => {
			const known = codes.get(hexcode) ?? [];
			codes.set(hexcode, [...known, ...value.filter((code: string): boolean => !known.includes(code))]);
		});
	});
	return codes;
}

/* Mixed tones in one sequence (two people, two tones) are left out: one tone
   choice cannot reach them. Only a complete 1…5 set of single-tone forms counts. */
function readSkins(raw: readonly z.output<typeof CompactSkinSchema>[] | undefined): readonly string[] | undefined {
	const skins = TONE_MODIFIERS.map((modifier: string): string | undefined => {
		const matches = (raw ?? []).flatMap((skin) => (skin?.hexcode.includes(modifier) === true ? [skin] : []));
		const [only] = matches.length === 1 ? matches : [];
		const single = only !== undefined && TONE_MODIFIERS.every((other: string): boolean => other === modifier || !only.hexcode.includes(other));
		return single ? only.unicode : undefined;
	});
	return skins.every((skin: string | undefined): skin is string => skin !== undefined) ? skins : undefined;
}

interface OrderedEmoji {
	readonly order: number;
	readonly emoji: EmojiPickerEmoji;
}

/** Turns emojibase-data's compact file, messages and shortcode sets into picker data, parsing each first. */
export function emojiPickerDataFromEmojibase(files: EmojibaseFiles): EmojiPickerData {
	const locale = files.locale ?? "en";
	const codes = mergeShortcodes(files.shortcodes ?? []);
	const ordered: OrderedEmoji[] = [];
	EmojibaseCompactSchema.parse(files.compact).forEach((item): void => {
		const category = item?.group === undefined ? null : (GROUPS.at(item.group) ?? null);
		if (item === null || category === null) {
			return;
		}
		ordered.push({
			order: item.order ?? 0,
			emoji: {
				id: item.hexcode,
				emoji: item.unicode,
				label: item.label,
				tags: item.tags ?? [],
				shortcodes: codes.get(item.hexcode) ?? [],
				category,
				skins: readSkins(item.skins),
			},
		});
	});
	const emojis = ordered.sort((left: OrderedEmoji, right: OrderedEmoji): number => left.order - right.order).map((entry: OrderedEmoji): EmojiPickerEmoji => entry.emoji);
	const categories: Partial<Record<EmojiPickerCategory, string>> = {};
	EmojibaseMessagesSchema.parse(files.messages ?? {}).groups.forEach((group): void => {
		const key = group === null || group.message === "" ? undefined : MESSAGE_GROUPS.get(group.key);
		if (group !== null && key !== undefined) {
			categories[key] = capitalize(group.message, locale);
		}
	});
	return { locale, emojis, categories };
}

/* -------------------------------------------------------------------------- */
/*                                   Values                                   */
/* -------------------------------------------------------------------------- */

/** The category a custom emoji lands in when it names none. */
export const EMOJI_PICKER_CUSTOM_CATEGORY = "custom";

// Value comparison and search live once in `@workspace/ui-kit-logic` (plan item F-05), shared with the web kit; they
// are re-exported here so the native picker's imports stay as they were.
export { bareEmojiValue, findEmoji, foldSearchText, getEmojiValue, isEmojiValue, searchEmojis, type SearchEmojisOptions } from "@workspace/ui-kit-logic";

/** A custom emoji as picker data: no native glyph, its id as the shortcode unless it names some. */
export function normalizeCustomEmoji(emoji: EmojiPickerCustomEmoji): EmojiPickerEmoji {
	return {
		id: emoji.id,
		emoji: "",
		label: emoji.label,
		tags: emoji.tags ?? [],
		shortcodes: emoji.shortcodes !== undefined && emoji.shortcodes.length > 0 ? emoji.shortcodes : [emoji.id],
		category: emoji.category ?? EMOJI_PICKER_CUSTOM_CATEGORY,
		src: emoji.src,
	};
}

/* -------------------------------------------------------------------------- */
/*                                 Shortcodes                                 */
/* -------------------------------------------------------------------------- */

/** A shortcode being typed at the end of the text: a colon, then two or more code characters. */
const OPEN_SHORTCODE = /(?:^|\s):(?<code>[\w+-]{2,})$/u;
/** A closed shortcode anywhere in the text. */
const CLOSED_SHORTCODE = /:(?<code>[\w+-]+):/gu;

/** The shortcode being typed at the end of `text` (`"nice :thu"` → `"thu"`), or `null`. */
export function openShortcodeOf(text: string): string | null {
	return OPEN_SHORTCODE.exec(text)?.groups?.code ?? null;
}

/** `text` with its trailing open shortcode (`:thu`) replaced by `value`. */
export function completeShortcode(text: string, value: string): string {
	const code = openShortcodeOf(text);
	return code === null ? text : `${text.slice(0, text.length - code.length - 1)}${value}`;
}

/** `text` with every closed shortcode that names a Unicode emoji (`:tada:`) swapped for that emoji; unknown codes stay. */
export function replaceShortcodes(text: string, emojis: readonly EmojiPickerEmoji[]): string {
	return text.replace(CLOSED_SHORTCODE, (whole: string, code: string): string => {
		const emoji = emojis.find((candidate: EmojiPickerEmoji): boolean => candidate.src === undefined && candidate.shortcodes.includes(code));
		return emoji === undefined ? whole : emoji.emoji;
	});
}
