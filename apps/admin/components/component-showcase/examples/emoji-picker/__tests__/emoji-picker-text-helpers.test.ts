// The emoji examples' text helpers: a toned emoji names its tone, a reaction names who reacted with "you" last, and
// a message splits into plain runs and `:shortcode:` tokens in order.
import type { EmojiPickerEmoji } from "@workspace/ui/lib/emoji-picker/data";
import { describe, expect, it } from "vitest";

import { labelOf, namesOf } from "../emoji-picker-3";
import { replyCountLabel, segmentText } from "../emoji-picker-5";
import { insertSpaced } from "../emoji-picker-7";

const TONE_NAMES: Parameters<typeof labelOf>[2] = ["Default", "Light", "Medium-light", "Medium", "Medium-dark", "Dark"];
const WAVE: EmojiPickerEmoji = { id: "1F44B", emoji: "👋", label: "waving hand", tags: [], shortcodes: ["wave"], category: "people", version: 0.6, skins: [] };
const FIRE: EmojiPickerEmoji = { id: "1F525", emoji: "🔥", label: "fire", tags: [], shortcodes: ["fire"], category: "travel", version: 0.6 };
const MEDIUM_TONE = 3;

describe("emoji-picker-3 reaction labels", () => {
	it("names the tone of a toned emoji, and nothing extra for the default tone or an untoned emoji", () => {
		expect(labelOf(WAVE, MEDIUM_TONE, TONE_NAMES)).toBe("waving hand, medium skin tone");
		expect(labelOf(WAVE, 0, TONE_NAMES)).toBe("waving hand");
		expect(labelOf(FIRE, MEDIUM_TONE, TONE_NAMES)).toBe("fire");
	});

	it("lists who reacted with you last, and says You when it is only you", () => {
		expect(namesOf({ emoji: "👍", label: "thumbs up", people: ["Amara", "Priya"], mine: true })).toBe("Amara, Priya and you");
		expect(namesOf({ emoji: "👍", label: "thumbs up", people: [], mine: true })).toBe("You");
		expect(namesOf({ emoji: "👍", label: "thumbs up", people: ["Amara"], mine: false })).toBe("Amara");
		expect(namesOf({ emoji: "👍", label: "thumbs up", people: [], mine: false })).toBe("");
	});
});

describe("emoji-picker-7 spaced insertion", () => {
	it("spaces an emoji off the words on both sides, and lands the caret after it", () => {
		expect(insertSpaced("Great job", 5, 5, "🎉")).toEqual({ text: "Great 🎉 job", caret: 8 });
		expect(insertSpaced("Greatjob", 5, 5, "🎉")).toEqual({ text: "Great 🎉 job", caret: 8 });
	});

	it("spaces an emoji off a word that follows it straight away", () => {
		expect(insertSpaced("Thanks", 0, 0, "🙏")).toEqual({ text: "🙏 Thanks", caret: 2 });
	});

	it("adds no space at the start, before a space, or after another emoji", () => {
		expect(insertSpaced("", 0, 0, "🎉")).toEqual({ text: "🎉", caret: 2 });
		expect(insertSpaced("Great ", 6, 6, "🎉")).toEqual({ text: "Great 🎉", caret: 8 });
		expect(insertSpaced("🎉", 2, 2, "🚀")).toEqual({ text: "🎉🚀", caret: 4 });
	});
});

describe("emoji-picker-5 reply count", () => {
	it("counts one reply in the singular and more in the plural", () => {
		expect(replyCountLabel(1)).toBe("1 reply");
		expect(replyCountLabel(2)).toBe("2 replies");
	});
});

describe("emoji-picker-5 message segments", () => {
	it("splits plain runs from shortcodes, including two codes side by side and a trailing run", () => {
		expect(segmentText("hi :party_parrot::shipit: done").map((segment) => segment.text)).toEqual(["hi ", ":party_parrot:", ":shipit:", " done"]);
		expect(segmentText(":wave:").map((segment) => segment.offset)).toEqual([0]);
	});
});
