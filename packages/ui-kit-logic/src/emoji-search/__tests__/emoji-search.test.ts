import { describe, expect, it } from "vitest";

import { bareEmojiValue, findEmoji, foldSearchText, getEmojiValue, isEmojiValue, searchEmojis, type SearchableEmoji } from "../emoji-search";

const VS16 = "\u{FE0F}";

const GRINNING: SearchableEmoji = { id: "1F600", emoji: "😀", label: "grinning face", tags: ["face", "grin"], shortcodes: ["grinning"] };
const THUMBS_UP: SearchableEmoji = {
	id: "1F44D",
	emoji: `👍${VS16}`,
	label: "thumbs up",
	tags: ["+1", "hand"],
	shortcodes: ["thumbsup", "+1"],
	skins: ["👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"],
};
const CAT: SearchableEmoji = { id: "1F431", emoji: "🐱", label: "cat face", tags: ["pet", "kitten"], shortcodes: ["cat"] };
const NEKO: SearchableEmoji = { id: "neko", emoji: "", label: "ネコ", tags: [], shortcodes: [], src: "https://cdn.example/neko.png" };
const PARROT: SearchableEmoji = { id: "parrot", emoji: "", label: "Party parrot", tags: ["celebrate"], shortcodes: ["partyparrot"], src: "https://cdn.example/parrot.gif" };
const CAFE: SearchableEmoji = { id: "2615", emoji: "☕", label: "café latte", tags: ["drink"], shortcodes: ["coffee"] };
const ALL: readonly SearchableEmoji[] = [GRINNING, THUMBS_UP, CAT, NEKO, PARROT, CAFE];

const ids = (emojis: readonly SearchableEmoji[]): string[] => emojis.map((emoji) => emoji.id);

describe("emoji values (F-05: one implementation for web and native)", () => {
	it("compares without the variation selector", () => {
		expect(bareEmojiValue(`👍${VS16}`)).toBe("👍");
		expect(bareEmojiValue("👍")).toBe("👍");
	});

	it("writes the default glyph, a skin tone, or a custom emoji's shortcode", () => {
		expect(getEmojiValue(THUMBS_UP)).toBe(THUMBS_UP.emoji);
		expect(getEmojiValue(THUMBS_UP, 3)).toBe("👍🏽");
		expect(getEmojiValue(GRINNING, 2)).toBe("😀");
		expect(getEmojiValue(PARROT)).toBe(":partyparrot:");
		expect(getEmojiValue(NEKO)).toBe(":neko:");
	});

	it("recognises a stored value in any tone, with or without VS16", () => {
		expect(isEmojiValue(THUMBS_UP, "👍")).toBe(true);
		expect(isEmojiValue(THUMBS_UP, "👍🏿")).toBe(true);
		expect(isEmojiValue(GRINNING, "👍")).toBe(false);
	});

	it("finds a stored value's emoji, and nothing for an empty one", () => {
		expect(findEmoji(ALL, "👍🏻")?.id).toBe("1F44D");
		expect(findEmoji(ALL, ":partyparrot:")?.id).toBe("parrot");
		expect(findEmoji(ALL, "🦄")).toBeUndefined();
		expect(findEmoji(ALL, "")).toBeUndefined();
		expect(findEmoji(ALL, null)).toBeUndefined();
		expect(findEmoji(ALL, undefined)).toBeUndefined();
	});
});

describe("foldSearchText", () => {
	it("drops accents, folds case and reads hiragana as katakana", () => {
		expect(foldSearchText("Café")).toBe("cafe");
		expect(foldSearchText("ねこ")).toBe("ネコ");
	});
});

describe("searchEmojis", () => {
	it("matches names, shortcodes (colons ignored) and keywords; every word must match", () => {
		expect(ids(searchEmojis(ALL, ":thumbsup:"))).toStrictEqual(["1F44D"]);
		expect(ids(searchEmojis(ALL, "cat face"))).toStrictEqual(["1F431"]);
		expect(ids(searchEmojis(ALL, "kitten"))).toStrictEqual(["1F431"]);
		expect(ids(searchEmojis(ALL, "cat unicorn"))).toStrictEqual([]);
	});

	it("puts a pasted emoji first, folds accents and kana, and finds a part inside a name", () => {
		expect(ids(searchEmojis(ALL, "🐱"))).toStrictEqual(["1F431"]);
		expect(ids(searchEmojis(ALL, "cafe"))).toStrictEqual(["2615"]);
		expect(ids(searchEmojis(ALL, "ねこ"))).toStrictEqual(["neko"]);
		expect(ids(searchEmojis(ALL, "rrot"))).toStrictEqual(["parrot"]);
		// Inside the name only — in no word's start, shortcode or keyword.
		expect(ids(searchEmojis(ALL, "afe"))).toStrictEqual(["2615"]);
	});

	it("ranks exact over prefix over substring, and keeps input order on ties", () => {
		expect(ids(searchEmojis(ALL, "face"))).toStrictEqual(["1F600", "1F431"]);
		expect(ids(searchEmojis(ALL, "grinning face"))).toStrictEqual(["1F600"]);
		expect(ids(searchEmojis(ALL, "coffee"))).toStrictEqual(["2615"]);
		expect(ids(searchEmojis(ALL, "coff"))).toStrictEqual(["2615"]);
		expect(ids(searchEmojis(ALL, "ffe"))).toStrictEqual(["2615"]);
		expect(ids(searchEmojis(ALL, "drink"))).toStrictEqual(["2615"]);
		expect(ids(searchEmojis(ALL, "cele"))).toStrictEqual(["parrot"]);
		expect(ids(searchEmojis(ALL, "ebrat"))).toStrictEqual(["parrot"]);
		expect(ids(searchEmojis(ALL, "thumbs"))).toStrictEqual(["1F44D"]);
	});

	it("answers nothing for a blank query, and honours the limit", () => {
		expect(searchEmojis(ALL, "   ")).toStrictEqual([]);
		expect(searchEmojis(ALL, "::")).toStrictEqual([]);
		expect(ids(searchEmojis(ALL, "face", { limit: 1 }))).toStrictEqual(["1F600"]);
	});

	it("reuses its search index for the same emoji (same answer twice)", () => {
		expect(ids(searchEmojis(ALL, "pet"))).toStrictEqual(ids(searchEmojis(ALL, "pet")));
	});
});
