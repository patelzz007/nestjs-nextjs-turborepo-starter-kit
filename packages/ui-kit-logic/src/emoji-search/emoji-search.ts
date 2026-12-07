// ============================================
// emoji-search/emoji-search.ts — matching and ranking emoji, shared by the web and native emoji pickers (plan F-05)
// ============================================
// The web kit (`@workspace/ui/lib/emoji-picker/search`) and the native kit (`@workspace/ui-native/lib/emoji-picker`)
// each carried this code. It lives here once; each kit re-exports it beside its own data loading.
//
// Design (OOP / SOLID):
// - SRP: value comparison and search only — no data loading, no rendering.
// - DIP / ISP: every function is generic over `SearchableEmoji`, the few fields it reads, so either kit's richer emoji
//   type works without this module knowing it.
// - Pure functions; the one cache (`searchIndexCache`) is a WeakMap keyed by the emoji object, so it never leaks.

/** The fields of an emoji the search reads. Both kits' emoji types have them. */
export interface SearchableEmoji {
	readonly id: string;
	/** The native glyph; empty for a custom (image) emoji. */
	readonly emoji: string;
	readonly label: string;
	readonly tags: readonly string[];
	readonly shortcodes: readonly string[];
	/** The five skin-tone variants, lightest first; absent when the emoji has none. */
	readonly skins?: readonly string[] | undefined;
	/** A custom emoji's image; absent for a Unicode emoji. */
	readonly src?: string | undefined;
}

/** A skin tone: 0 is the default (untoned) glyph, 1–5 the five skin tones, lightest first. Both kits' tone types are this union. */
export type EmojiSkinTone = 0 | 1 | 2 | 3 | 4 | 5;

/* emojibase writes the fully qualified form (thumbs up with VS16), while stored text and older data often carry the bare
   one, so values compare without the selector. */
const VARIATION_SELECTOR = /\u{FE0F}/gu;

/**
 * A value without its emoji variation selector (VS16), for comparison.
 *
 * **How to use:** `bareEmojiValue(stored) === bareEmojiValue(candidate)`.
 * **Where to use:** anywhere two emoji strings are compared.
 * **Design:** a pure normaliser (SRP).
 */
export function bareEmojiValue(text: string): string {
	return text.replace(VARIATION_SELECTOR, "");
}

/**
 * The value a pick stores: the toned native emoji, or `:shortcode:` for a custom one.
 *
 * **How to use:** `getEmojiValue(emoji, skinTone)`; tone 0 is the default (untoned) glyph, 1–5 the skin tones.
 * **Where to use:** when a picker hands its selection to the caller.
 * **Design:** pure; generic over the emoji type (DIP).
 */
export function getEmojiValue(emoji: SearchableEmoji, skinTone: EmojiSkinTone = 0): string {
	if (emoji.src !== undefined) {
		const [shortcode = emoji.id] = emoji.shortcodes;
		return `:${shortcode}:`;
	}
	if (skinTone === 0) {
		return emoji.emoji;
	}
	return emoji.skins?.[skinTone - 1] ?? emoji.emoji;
}

/**
 * Whether a stored value is this emoji: any tone, with or without VS16.
 *
 * **Where to use:** marking the selected cell, finding a stored value's emoji.
 * **Design:** pure (SRP).
 */
export function isEmojiValue(emoji: SearchableEmoji, value: string): boolean {
	const target = bareEmojiValue(value);
	return bareEmojiValue(getEmojiValue(emoji)) === target || (emoji.skins ?? []).some((skin: string): boolean => bareEmojiValue(skin) === target);
}

/**
 * The emoji a stored value came from (any tone, or a custom emoji's `:shortcode:`), or `undefined`.
 *
 * **How to use:** `findEmoji(data.emojis, value)`.
 * **Where to use:** turning a stored reaction back into its emoji for display.
 * **Design:** pure, generic (returns the caller's own emoji type).
 */
export function findEmoji<TEmoji extends SearchableEmoji>(emojis: readonly TEmoji[], value: string | null | undefined): TEmoji | undefined {
	if (value === null || value === undefined || value === "") {
		return undefined;
	}
	return emojis.find((emoji: TEmoji): boolean => isEmojiValue(emoji, value));
}

const COMBINING_MARKS = /\p{M}/gu;
const HIRAGANA = /[ぁ-ゖ]/gu;
/** Hiragana → katakana is a fixed code-point offset. */
const HIRAGANA_TO_KATAKANA_OFFSET = 0x60;

/**
 * Search-folded text: accents drop, case folds, and hiragana reads as katakana, so ねこ finds ネコ.
 *
 * **Where to use:** both sides of every search comparison.
 * **Design:** a pure normaliser (SRP).
 */
export function foldSearchText(text: string): string {
	return (
		text
			.normalize("NFKD")
			.replace(COMBINING_MARKS, "")
			.toLowerCase()
			// Each match is one hiragana letter (a single UTF-16 unit), so its char code is its code point.
			.replace(HIRAGANA, (kana: string): string => String.fromCharCode(kana.charCodeAt(0) + HIRAGANA_TO_KATAKANA_OFFSET))
	);
}

interface SearchIndex {
	readonly label: string;
	readonly words: readonly string[];
	readonly tags: readonly string[];
	readonly shortcodes: readonly string[];
}

const WORD_SEPARATORS = /[\s:,-]+/u;
const WHITESPACE = /\s+/u;
const COLONS = /:/gu;

const searchIndexCache = new WeakMap<SearchableEmoji, SearchIndex>();

function searchIndexOf(emoji: SearchableEmoji): SearchIndex {
	const cached = searchIndexCache.get(emoji);
	if (cached !== undefined) {
		return cached;
	}
	const label = foldSearchText(emoji.label);
	const index: SearchIndex = {
		label,
		words: label.split(WORD_SEPARATORS).filter((word: string): boolean => word !== ""),
		tags: emoji.tags.map(foldSearchText),
		shortcodes: emoji.shortcodes.map(foldSearchText),
	};
	searchIndexCache.set(emoji, index);
	return index;
}

/** How well one field matches one term. Exact beats a prefix beats a substring; a name or shortcode beats a keyword. */
const SEARCH_SCORE = {
	exactValue: 1000,
	exactName: 100,
	shortcodePrefix: 80,
	namePrefix: 75,
	wordPrefix: 70,
	exactTag: 60,
	tagPrefix: 50,
	nameSubstring: 35,
	shortcodeSubstring: 30,
	tagSubstring: 20,
} satisfies Record<string, number>;

function scoreField(field: string, term: string, exact: number, prefix: number, substring: number): number {
	if (field === term) {
		return exact;
	}
	if (field.startsWith(term)) {
		return prefix;
	}
	return field.includes(term) ? substring : 0;
}

/** The best field match for one term. */
function scoreTerm(index: SearchIndex, term: string): number {
	const scores: number[] = [
		index.label === term ? SEARCH_SCORE.exactName : 0,
		index.label.startsWith(term) ? SEARCH_SCORE.namePrefix : 0,
		...index.shortcodes.map((code: string): number => scoreField(code, term, SEARCH_SCORE.exactName, SEARCH_SCORE.shortcodePrefix, SEARCH_SCORE.shortcodeSubstring)),
		...index.words.map((word: string): number => (word.startsWith(term) ? SEARCH_SCORE.wordPrefix : 0)),
		...index.tags.map((tag: string): number => scoreField(tag, term, SEARCH_SCORE.exactTag, SEARCH_SCORE.tagPrefix, SEARCH_SCORE.tagSubstring)),
	];
	const best = Math.max(...scores);
	return best === 0 && index.label.includes(term) ? SEARCH_SCORE.nameSubstring : best;
}

function scoreEmoji(emoji: SearchableEmoji, terms: readonly string[], exact: string): number {
	if (exact !== "" && isEmojiValue(emoji, exact)) {
		return SEARCH_SCORE.exactValue;
	}
	const index = searchIndexOf(emoji);
	let score = 0;
	for (const term of terms) {
		const termScore = scoreTerm(index, term);
		if (termScore === 0) {
			return 0;
		}
		score += termScore;
	}
	return score;
}

/** Options of {@link searchEmojis}. */
export interface SearchEmojisOptions {
	/** The most results to return; all of them when omitted. */
	readonly limit?: number | undefined;
}

interface ScoredEmoji<TEmoji> {
	readonly emoji: TEmoji;
	readonly score: number;
	readonly at: number;
}

/**
 * Ranks emoji against a query. Every word must match the name, a keyword or a shortcode; colons around a shortcode are
 * ignored, so `:thumbsup:` works; pasting an emoji itself ranks it first. Ties keep the input order.
 *
 * **How to use:** `searchEmojis(data.emojis, query, { limit: 50 })`.
 * **Where to use:** the emoji pickers' search box and shortcode completion, web and native.
 * **Design:** pure and generic over the caller's emoji type (DIP); scoring is a fixed table (OCP — re-weighting is data).
 */
export function searchEmojis<TEmoji extends SearchableEmoji>(emojis: readonly TEmoji[], query: string, options: SearchEmojisOptions = {}): TEmoji[] {
	const terms = foldSearchText(query)
		.replace(COLONS, " ")
		.split(WHITESPACE)
		.filter((term: string): boolean => term !== "");
	if (terms.length === 0) {
		return [];
	}
	const exact = query.trim();
	const scored: ScoredEmoji<TEmoji>[] = [];
	emojis.forEach((emoji: TEmoji, at: number): void => {
		const score = scoreEmoji(emoji, terms, exact);
		if (score > 0) {
			scored.push({ emoji, score, at });
		}
	});
	scored.sort((left: ScoredEmoji<TEmoji>, right: ScoredEmoji<TEmoji>): number => right.score - left.score || left.at - right.at);
	const ranked = scored.map((entry: ScoredEmoji<TEmoji>): TEmoji => entry.emoji);
	return options.limit === undefined ? ranked : ranked.slice(0, options.limit);
}
