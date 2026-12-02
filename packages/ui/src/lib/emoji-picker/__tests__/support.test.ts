import { afterEach, describe, expect, it, vi } from "vitest";

import type { EmojiPickerEmoji } from "../data";
import { detectEmojiSupport, type EmojiProbeContext, FULL_EMOJI_SUPPORT } from "../support";

const EMOJIS: readonly EmojiPickerEmoji[] = [{ id: "1F600", emoji: "😀", label: "grinning face", tags: [], shortcodes: [], category: "smileys", version: 1 }];

/** 🇪🇺, the flag the probe draws. */
const FLAG = "\u{1F1EA}\u{1F1FA}";

/** How the fake font draws a text: a color glyph, a missing-glyph box (takes the fill color), nothing, or several glyphs side by side. */
type Drawing = "emoji" | "box" | "blank" | "wide";

/** The probe's canvas: 40 × 20 px, four bytes a pixel. */
const PROBE_BYTES = 40 * 20 * 4;
const GLYPH_WIDTH = 20;
const WIDE_WIDTH = 60;

const FILL_COLORS: ReadonlyMap<string, readonly number[]> = new Map([
	["red", [255, 0, 0, 255]],
	["blue", [0, 0, 255, 255]],
]);
const EMOJI_PIXEL: readonly number[] = [250, 200, 40, 255];

/** A 2D context drawing with a fake font: `font` says how each text draws (a color glyph when not listed). */
class FakeFontContext implements EmojiProbeContext {
	public font = "";
	public textBaseline: CanvasTextBaseline = "alphabetic";
	/** The probe only ever fills with a color name. */
	public fillStyle = "black";
	public readonly drawn: string[] = [];
	private _last = "";
	private readonly _font: ReadonlyMap<string, Drawing>;

	public constructor(font: ReadonlyMap<string, Drawing>) {
		this._font = font;
	}

	public clearRect(): void {
		this._last = "";
	}

	public fillText(text: string): void {
		this._last = text;
		this.drawn.push(text);
	}

	public getImageData(): { readonly data: Uint8ClampedArray } {
		const data = new Uint8ClampedArray(PROBE_BYTES);
		const drawing = this.drawingOf(this._last);
		const pixel = drawing === "blank" ? [] : drawing === "box" ? (FILL_COLORS.get(this.fillStyle) ?? []) : EMOJI_PIXEL;
		data.set(pixel);
		return { data };
	}

	public measureText(text: string): { readonly width: number } {
		return { width: this.drawingOf(text) === "wide" ? WIDE_WIDTH : GLYPH_WIDTH };
	}

	private drawingOf(text: string): Drawing {
		return this._font.get(text) ?? "emoji";
	}
}

/** One emoji of `version`. */
function emoji(text: string, version: number, extra: Partial<EmojiPickerEmoji> = {}): EmojiPickerEmoji {
	return { id: text, emoji: text, label: text, tags: [], shortcodes: [], category: "smileys", version, ...extra };
}

/** The newest emoji of three versions, 13, 14 and 15. */
const VERSIONED: readonly EmojiPickerEmoji[] = [emoji("🥲", 13), emoji("🫠", 14), emoji("🫨", 15)];

afterEach((): void => {
	vi.restoreAllMocks();
});

describe("detectEmojiSupport", () => {
	it("reports full support when the canvas cannot be read", (): void => {
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
		expect(detectEmojiSupport(EMOJIS)).toBe(FULL_EMOJI_SUPPORT);
	});

	it("reports full support where there is no document to draw on (server rendering)", (): void => {
		vi.stubGlobal("document", undefined);
		try {
			expect(detectEmojiSupport([...EMOJIS])).toBe(FULL_EMOJI_SUPPORT);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("reports full support when asking for the canvas throws", (): void => {
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((): null => {
			throw new Error("blocked");
		});
		expect(detectEmojiSupport([...EMOJIS])).toBe(FULL_EMOJI_SUPPORT);
	});

	it("caches the result per data set", (): void => {
		const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
		const emojis: readonly EmojiPickerEmoji[] = [...EMOJIS];
		detectEmojiSupport(emojis);
		detectEmojiSupport(emojis);
		expect(getContext).toHaveBeenCalledTimes(1);
	});

	it("reports no limit when the device draws the newest version, and flags when it draws the flag", (): void => {
		const context = new FakeFontContext(new Map());

		expect(detectEmojiSupport([...VERSIONED], () => context)).toEqual({ version: Number.POSITIVE_INFINITY, flags: true });
		expect(context.font).toContain("20px");
		expect(context.textBaseline).toBe("top");
	});

	it("reports the newest version the device draws, probing newest first", (): void => {
		const context = new FakeFontContext(new Map<string, Drawing>([["🫨", "box"]]));

		expect(detectEmojiSupport([...VERSIONED], () => context)).toEqual({ version: 14, flags: true });
		// Newest first (15, then 14), each sample drawn twice (red, then blue); never the oldest once 14 draws.
		expect(context.drawn.filter((text: string): boolean => text !== FLAG)).toEqual(["🫨", "🫨", "🫠", "🫠"]);
	});

	it.each<[string, Drawing]>([
		["a missing-glyph box", "box"],
		["nothing at all", "blank"],
		["an unjoined sequence wider than one glyph", "wide"],
	])("does not count a version whose sample draws as %s", (_case: string, drawing: Drawing): void => {
		const context = new FakeFontContext(
			new Map<string, Drawing>([
				["🫨", drawing],
				["🫠", drawing],
			]),
		);

		expect(detectEmojiSupport([...VERSIONED], () => context).version).toBe(13);
	});

	it("reports no flags when the flag draws as letters in boxes", (): void => {
		const context = new FakeFontContext(new Map<string, Drawing>([[FLAG, "box"]]));

		expect(detectEmojiSupport([...VERSIONED], () => context)).toEqual({ version: Number.POSITIVE_INFINITY, flags: false });
	});

	it("reports full support when not even the oldest version draws (a blocked or noised canvas)", (): void => {
		const context = new FakeFontContext(new Map<string, Drawing>(VERSIONED.map((item): [string, Drawing] => [item.emoji, "blank"])));

		expect(detectEmojiSupport([...VERSIONED], () => context)).toBe(FULL_EMOJI_SUPPORT);
		expect(context.drawn).not.toContain(FLAG);
	});

	it("reports full support for data with nothing to probe", (): void => {
		const context = new FakeFontContext(new Map());

		expect(detectEmojiSupport([], () => context)).toBe(FULL_EMOJI_SUPPORT);
		expect(context.drawn).toEqual([]);
	});

	it("probes one native emoji per version, never a custom emoji or a flag", (): void => {
		const context = new FakeFontContext(new Map());
		const emojis = [emoji("🫠", 14), emoji("🫡", 14), emoji("party", 15, { emoji: "", src: "/party.png" }), emoji(FLAG, 15)];

		detectEmojiSupport(emojis, () => context);

		expect([...new Set(context.drawn)]).toEqual(["🫠", FLAG]);
	});
});
