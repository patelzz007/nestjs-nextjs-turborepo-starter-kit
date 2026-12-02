import { emojiPickerDataFromEmojibase, getEmojiValue, normalizeCustomEmoji, searchEmojis } from "../emoji-picker";

const COMPACT = [
	{ group: 0, hexcode: "1F600", label: "grinning face", tags: ["grin"], unicode: "😀" },
	{ group: 3, hexcode: "1F431", label: "cat face", order: 4, unicode: "🐱" },
];

const DATA = emojiPickerDataFromEmojibase({
	compact: COMPACT,
	messages: {
		groups: [
			{ key: "smileys-emotion", message: "" },
			{ key: "animals-nature", message: "animals & nature" },
		],
	},
});

describe("emojiPickerDataFromEmojibase at its edges", () => {
	it("puts an emoji with no order first, gives one with no tags or shortcodes empty lists, and skips a category with no name", () => {
		expect(DATA.locale).toBe("en");
		expect(DATA.emojis.map((emoji) => emoji.id)).toStrictEqual(["1F600", "1F431"]);
		expect(DATA.emojis.at(-1)).toStrictEqual(expect.objectContaining({ tags: [], shortcodes: [] }));
		expect(DATA.categories).toStrictEqual({ nature: "Animals & nature" });
	});
});

describe("values at their edges", () => {
	it("keeps the plain glyph for a tone the emoji does not have, and writes a custom emoji by its first shortcode", () => {
		const [grinning] = DATA.emojis;
		expect(grinning === undefined ? "" : getEmojiValue(grinning, 2)).toBe("😀");

		const party = normalizeCustomEmoji({ id: "parrot", label: "party parrot", shortcodes: ["party"], category: "fun", src: "https://example.com/parrot.gif" });
		expect(party).toStrictEqual(expect.objectContaining({ shortcodes: ["party"], category: "fun" }));
		expect(getEmojiValue(party)).toBe(":party:");
		expect(normalizeCustomEmoji({ id: "blob", label: "blob", shortcodes: [], src: "https://example.com/blob.png" }).shortcodes).toStrictEqual(["blob"]);
	});
});

describe("searchEmojis at its edges", () => {
	it("puts the emoji a query is exactly first, and finds a name by a part inside a word", () => {
		expect(searchEmojis(DATA.emojis, "🐱").map((emoji) => emoji.id)).toStrictEqual(["1F431"]);
		expect(searchEmojis(DATA.emojis, "ace").map((emoji) => emoji.id)).toStrictEqual(["1F600", "1F431"]);
		expect(searchEmojis(DATA.emojis, "ace", { limit: 1 }).map((emoji) => emoji.id)).toStrictEqual(["1F600"]);
	});

	it("ranks an exact name, then a shortcode's start, then a tag's start", () => {
		const party = normalizeCustomEmoji({ id: "parrot", label: "party parrot", shortcodes: ["partyparrot"], src: "https://example.com/parrot.gif" });
		const emojis = [...DATA.emojis, party];

		expect(searchEmojis(emojis, "cat face").map((emoji) => emoji.id)).toStrictEqual(["1F431"]);
		const blob = normalizeCustomEmoji({ id: "blob", label: "blob", shortcodes: [], src: "https://example.com/blob.png" });
		expect(searchEmojis([...emojis, blob], "blob").map((emoji) => emoji.id)).toStrictEqual(["blob"]);
		expect(searchEmojis(emojis, "partyp").map((emoji) => emoji.id)).toStrictEqual(["parrot"]);
		expect(searchEmojis(emojis, "gri").map((emoji) => emoji.id)).toStrictEqual(["1F600"]);
	});
});

describe("getEmojiValue for an emoji built by hand", () => {
	it("writes a custom emoji with no shortcode by its id, and a tone the emoji has no skins for as the plain glyph", () => {
		const parrot = { ...normalizeCustomEmoji({ id: "parrot", label: "party parrot", shortcodes: ["party"], src: "https://example.com/parrot.gif" }), shortcodes: [] };
		const [grinning] = DATA.emojis;

		expect(getEmojiValue(parrot)).toBe(":parrot:");
		expect(grinning === undefined ? "" : getEmojiValue({ ...grinning, skins: undefined }, 3)).toBe("😀");
	});
});
