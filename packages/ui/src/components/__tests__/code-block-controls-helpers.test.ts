// @vitest-environment node
// The copy and download controls' helpers: the text they act on (the code, else the highlighted lines, else nothing
// outside a block), where an "auto" control sits, and the file extension a download gets.
import { describe, expect, it } from "vitest";

import type { CodeBlockDocumentValue } from "../code-block-context";
import { documentText, extensionFor, resolvePosition } from "../code-block-controls";

function noop(): void {
	return;
}

function documentOf(code: string, texts: readonly string[]): CodeBlockDocumentValue {
	return {
		code,
		lines: texts.map((text: string, index: number) => ({ text, number: index + 1, tokens: [] })),
		selected: new Set<number>(),
		selectable: false,
		toggleLine: noop,
		clearSelection: noop,
		foldable: false,
		foldRegions: [],
		folded: new Set<number>(),
		toggleFold: noop,
		setFolded: noop,
	};
}

describe("documentText", () => {
	it("reads nothing outside a block, the code when there is some, and the lines otherwise", () => {
		expect(documentText(null)).toBe("");
		expect(documentText(documentOf("a\nb", ["ignored"]))).toBe("a\nb");
		expect(documentText(documentOf("", ["first", "second"]))).toBe("first\nsecond");
	});
});

describe("resolvePosition", () => {
	it("keeps an explicit position and resolves auto from where the control sits", () => {
		expect(resolvePosition("pinned", true)).toBe("pinned");
		expect(resolvePosition("auto", true)).toBe("inline");
		expect(resolvePosition("auto", false)).toBe("pinned");
	});
});

describe("extensionFor", () => {
	it("maps a known language, and falls back to txt for none or an unknown one", () => {
		expect(extensionFor("typescript")).toBe("ts");
		expect(extensionFor(undefined)).toBe("txt");
		expect(extensionFor("toString")).toBe("txt");
	});
});
