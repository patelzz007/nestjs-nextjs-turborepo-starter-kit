import { describe, expect, it } from "vitest";

import { countSmsSegments, isAllowedSmsCountry } from "../sms-segments";

describe("isAllowedSmsCountry", () => {
	it("allows a number only under one of the listed calling codes", () => {
		expect(isAllowedSmsCountry("+60123456789", ["60", "65"])).toBe(true);
		expect(isAllowedSmsCountry("+6591234567", ["60", "65"])).toBe(true);
		expect(isAllowedSmsCountry("+88212345678", ["60", "65"])).toBe(false);
	});

	it("allows nothing when no country is listed", () => {
		expect(isAllowedSmsCountry("+60123456789", [])).toBe(false);
	});
});

describe("countSmsSegments", () => {
	it("fits 160 GSM-7 characters in one segment, and splits longer text into 153-character parts", () => {
		expect(countSmsSegments("a".repeat(160))).toEqual({ encoding: "GSM-7", units: 160, segments: 1 });
		expect(countSmsSegments("a".repeat(161))).toEqual({ encoding: "GSM-7", units: 161, segments: 2 });
		expect(countSmsSegments("a".repeat(307))).toEqual({ encoding: "GSM-7", units: 307, segments: 3 });
	});

	it("counts a GSM-7 extension character (€, braces, brackets) as two units", () => {
		expect(countSmsSegments("€{}")).toEqual({ encoding: "GSM-7", units: 6, segments: 1 });
	});

	it("turns the whole message into UCS-2 for one character outside GSM-7: 70, then 67 per part", () => {
		expect(countSmsSegments(`${"a".repeat(69)}ą`).encoding).toBe("UCS-2");
		expect(countSmsSegments("中".repeat(70))).toEqual({ encoding: "UCS-2", units: 70, segments: 1 });
		expect(countSmsSegments("中".repeat(71))).toEqual({ encoding: "UCS-2", units: 71, segments: 2 });
	});

	it("counts an emoji outside the basic plane as two UCS-2 units", () => {
		expect(countSmsSegments("🎉")).toEqual({ encoding: "UCS-2", units: 2, segments: 1 });
	});
});
