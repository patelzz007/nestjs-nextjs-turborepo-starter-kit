// @vitest-environment node
// The code block's model on its own: indentation (a tab is two columns), blank lines, fold regions from indentation
// (nested, closed by a dedent, closed at the end, blank lines skipped), and the token style each highlight produces.
import { describe, expect, it } from "vitest";

import type { CodeBlockLine } from "../code-block-highlight";
import { computeFoldRegions, indentOf, isBlank, tokenStyle } from "../code-block-model";

function lines(...texts: readonly string[]): CodeBlockLine[] {
	return texts.map((text: string, index: number): CodeBlockLine => ({ text, number: index + 1, tokens: [{ content: text }] }));
}

describe("indentOf and isBlank", () => {
	it("counts spaces, and a tab as two columns", () => {
		expect(indentOf("    x")).toBe(4);
		expect(indentOf("\tx")).toBe(2);
		expect(indentOf("x")).toBe(0);
	});

	it("reads whitespace-only text as blank", () => {
		expect(isBlank("   ")).toBe(true);
		expect(isBlank(" x ")).toBe(false);
	});
});

describe("computeFoldRegions", () => {
	it("opens a region per indented run, nests them, and skips blank lines", () => {
		const regions = computeFoldRegions(lines("function a() {", "  if (x) {", "", "    y();", "  }", "}", "const b = 1;", "  tail();"));
		expect(regions).toEqual([
			{ start: 1, end: 5 },
			{ start: 2, end: 4 },
			{ start: 7, end: 8 },
		]);
	});

	it("finds nothing in flat code", () => {
		expect(computeFoldRegions(lines("a();", "b();"))).toEqual([]);
	});
});

describe("tokenStyle", () => {
	it("has no style for a plain token", () => {
		expect(tokenStyle({ content: "x" })).toBeUndefined();
	});

	it("carries the light and dark colours and each font style", () => {
		expect(tokenStyle({ content: "x", color: "#111", colorDark: "#eee", fontStyle: "italic" })).toEqual({ "--cb-c": "#111", "--cb-cd": "#eee", fontStyle: "italic" });
		expect(tokenStyle({ content: "x", fontStyle: "bold" })).toEqual({ fontWeight: 700 });
		expect(tokenStyle({ content: "x", colorDark: "#eee", fontStyle: "underline" })).toEqual({ "--cb-cd": "#eee", textDecoration: "underline" });
	});
});
