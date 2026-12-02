import { describe, expect, it } from "vitest";

import {
	channelIndex,
	channelRange,
	formatFixed,
	hslToHsv,
	hsvToHsl,
	hsvToRgb,
	isColorInSrgb,
	mapTriple,
	readChannel,
	resolveChannelSpace,
	rgbToHsv,
	snapToStep,
	toSpace,
	tripleAt,
	withChannel,
	withTripleAt,
	wrapHue,
	type ColorPickerColor,
} from "../color-space";

const GRAY_WITH_HUE: ColorPickerColor = { space: "hsv", channels: [210, 0, 50], alpha: 1 };

describe("colour space helpers", () => {
	it("wraps hues and formats numbers without trailing zeros or -0", (): void => {
		expect(wrapHue(-30)).toBe(330);
		expect(wrapHue(720)).toBe(0);
		expect(formatFixed(1.5, 2)).toBe("1.5");
		expect(formatFixed(-0.0001, 2)).toBe("0");
	});

	it("maps and edits triples by position", (): void => {
		expect(mapTriple([1, 2, 3], (value: number): number => value * 2)).toStrictEqual([2, 4, 6]);
		expect(tripleAt([1, 2, 3], 2)).toBe(3);
		expect(withTripleAt([1, 2, 3], 1, 9)).toStrictEqual([1, 9, 3]);
	});

	it("converts between rgb, hsv and hsl", (): void => {
		expect(rgbToHsv([255, 0, 0])).toStrictEqual([0, 100, 100]);
		expect(hsvToRgb([120, 100, 100])).toStrictEqual([0, 255, 0]);
		expect(hsvToHsl([0, 100, 100])).toStrictEqual([0, 100, 50]);
		expect(hslToHsv([0, 100, 50])).toStrictEqual([0, 100, 100]);
	});

	it("keeps the hue of a grey across spaces", (): void => {
		expect(toSpace(GRAY_WITH_HUE, "hsl")).toStrictEqual([210, 0, 50]);
		const [, chroma, hue] = toSpace(GRAY_WITH_HUE, "oklch");
		expect(chroma).toBeLessThan(0.001);
		expect(hue).toBe(210);
	});

	it("tells whether an OKLCH colour fits sRGB", (): void => {
		expect(isColorInSrgb({ space: "oklch", channels: [50, 0.05, 200], alpha: 1 })).toBe(true);
		expect(isColorInSrgb({ space: "oklch", channels: [70, 0.35, 150], alpha: 1 })).toBe(false);
		expect(isColorInSrgb({ space: "rgb", channels: [1, 2, 3], alpha: 1 })).toBe(true);
	});

	it("reads and writes channels in the right space", (): void => {
		expect(channelIndex("oklch", "hue")).toBe(2);
		expect(channelIndex("rgb", "hue")).toBeNull();
		expect(resolveChannelSpace("hue", "oklch")).toBe("oklch");
		expect(resolveChannelSpace("red", "hsl")).toBe("rgb");
		expect(resolveChannelSpace("alpha", "oklch")).toBe("rgb");
		expect(channelRange("rgb", "red")).toStrictEqual({ max: 255, step: 1 });
		expect(channelRange("oklch", "chroma")).toStrictEqual({ max: 0.4, step: 0.004 });
		expect(readChannel(GRAY_WITH_HUE, "hsv", "brightness")).toBe(50);
		expect(withChannel(GRAY_WITH_HUE, "hsv", "saturation", 80).channels).toStrictEqual([210, 80, 50]);
		expect(withChannel(GRAY_WITH_HUE, "hsv", "alpha", 2).alpha).toBe(1);
	});

	it("snaps to a step", (): void => {
		expect(snapToStep(0.123, 0.01)).toBe(0.12);
		expect(snapToStep(7, 5)).toBe(5);
	});
});

describe("colour space conversions at the edges", () => {
	const HSL_TEAL: ColorPickerColor = { space: "hsl", channels: [180, 50, 40], alpha: 1 };

	it("finds the hue of a colour whose strongest channel is green or blue", (): void => {
		expect(tripleAt(rgbToHsv([0, 255, 0]), 0)).toBe(120);
		expect(tripleAt(rgbToHsv([0, 0, 255]), 0)).toBe(240);
	});

	it("reads black as no saturation and no lightness, in HSL as in HSV", (): void => {
		expect(hslToHsv([0, 50, 0])).toEqual([0, 0, 0]);
		expect(rgbToHsv([0, 0, 0])).toEqual([0, 0, 0]);
	});

	it("goes from HSL straight to HSV, and through RGB to the others, keeping its hue", (): void => {
		expect(toSpace(HSL_TEAL, "hsv")).toEqual(hslToHsv([180, 50, 40]));
		expect(toSpace(HSL_TEAL, "rgb").map(Math.round)).toEqual([51, 153, 153]);
		expect(tripleAt(toSpace({ space: "rgb", channels: [51, 153, 153], alpha: 1 }, "hsl"), 0)).toBeCloseTo(180);
		expect(tripleAt(toSpace({ space: "oklch", channels: [60, 0, 250], alpha: 1 }, "hsv"), 0)).toBe(250);
	});

	it("reads and writes alpha whatever the space, and a channel the space lacks as 0", (): void => {
		expect(readChannel(HSL_TEAL, "hsl", "alpha")).toBe(1);
		expect(withChannel(HSL_TEAL, "hsl", "alpha", 2).alpha).toBe(1);
		expect(readChannel(HSL_TEAL, "rgb", "hue")).toBe(0);
		expect(withChannel(HSL_TEAL, "rgb", "hue", 90).channels).toEqual(toSpace(HSL_TEAL, "rgb"));
	});

	it("gives each channel its range and step", (): void => {
		expect(channelRange("rgb", "alpha")).toEqual({ max: 1, step: 0.01 });
		expect(channelRange("rgb", "red")).toEqual({ max: 255, step: 1 });
		expect(channelRange("hsl", "lightness")).toEqual({ max: 100, step: 1 });
	});
});
