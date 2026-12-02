import type { Code, Root, TableRow } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";

import { collectText, galleryItemFromRow, remarkCallouts, remarkDiagrams, remarkImageGallery, remarkTaskMarkers, splitGlossaryTerms } from "../remark-plugins";

function parsed(markdown: string): Root {
	return unified().use(remarkParse).use(remarkGfm).parse(markdown);
}

/** The Markdown as the pipeline parses it, with one plugin run over it. */
function transformed(markdown: string, plugin: () => (tree: Root) => void): Root {
	const tree = parsed(markdown);
	plugin()(tree);
	return tree;
}

/** The tree as text, to check what a plugin left in it. */
function textOf(markdown: string, plugin: () => (tree: Root) => void): string {
	return JSON.stringify(transformed(markdown, plugin).children);
}

/** The body rows of the Markdown's first table. */
function bodyRows(markdown: string): readonly TableRow[] {
	return parsed(markdown)
		.children.flatMap((node) => (node.type === "table" ? node.children : []))
		.slice(1);
}

describe("collectText", () => {
	it("reads a node with neither a value nor children as no text", () => {
		expect(collectText({ type: "break" })).toBe("");
	});
});

describe("remarkCallouts, unusual quotes", () => {
	it("titles a marked quote whose first block is not a paragraph, leaving its blocks as they were", () => {
		const [aside] = transformed("> - [!TIP] use a list", remarkCallouts).children;

		expect(aside).toMatchObject({ type: "blockquote", data: { hProperties: { "data-kind": "tip" } } });
		expect(JSON.stringify(aside)).toContain("[!TIP] use a list");
	});

	it("leaves a marker inside styled text where it is", () => {
		const [aside] = transformed("> **[!WARNING]** mind this", remarkCallouts).children;

		expect(aside).toMatchObject({ data: { hProperties: { "data-kind": "warning" } } });
		expect(JSON.stringify(aside)).toContain("[!WARNING]");
	});

	it("drops an emptied marker but keeps the paragraph's other words", () => {
		const [aside] = transformed("> [!NOTE] **Bold** words", remarkCallouts).children;

		expect(aside).toMatchObject({
			children: [
				{ type: "paragraph", children: [{ type: "text", value: "Note" }] },
				{ type: "paragraph", children: [{ type: "strong" }, { type: "text", value: " words" }] },
			],
		});
	});
});

describe("splitGlossaryTerms", () => {
	it("ends on a term with nothing after it", () => {
		expect(splitGlossaryTerms("Access uses RBAC").map((piece) => piece.type)).toEqual(["text", "emphasis"]);
	});
});

describe("remarkImageGallery, unusual tables", () => {
	it("leaves a table with only a header row alone", () => {
		expect(transformed("| a | b |\n| --- | --- |", remarkImageGallery).children.map((node) => node.type)).toEqual(["table"]);
	});

	it("titles an image without alt text by the row's words", () => {
		const [row] = bodyRows("| Screen | Shot |\n| --- | --- |\n| Home page | ![](./images/home.png) |");

		expect(row === undefined ? null : galleryItemFromRow(row)).toEqual({ title: "Home page", description: "", src: "/images/home.png", alt: "" });
	});

	it("keeps row words that do not start with the image's title as its description", () => {
		const [row] = bodyRows("| A | B |\n| --- | --- |\n| Words | ![Login](./images/login.png) |");

		expect(row === undefined ? null : galleryItemFromRow(row)).toEqual({ title: "Login", description: "Words", src: "/images/login.png", alt: "Login" });
	});
});

describe("remarkDiagrams, unusual errors", () => {
	it("names no line for a diagram the parser never placed", () => {
		const fence: Code = { type: "code", lang: "mermaid", value: "sequenceDiagram\n  A->>B: first; second" };

		expect(() => {
			remarkDiagrams()({ type: "root", children: [fence] });
		}).toThrow(/^Diagram does not parse: /u);
	});
});

describe("remarkCallouts and remarkTaskMarkers, more shapes", () => {
	it("leaves a quote whose first paragraph has no plain words alone", () => {
		expect(textOf("> **bold only**", remarkCallouts)).toContain('"value":"bold only"');
	});

	it("marks a task in a table cell that starts with one", () => {
		expect(textOf("| a |\n| --- |\n| [x] done |", remarkTaskMarkers)).not.toContain('"value":"[x] done"');
	});
});

describe("remarkTaskMarkers, unusual items", () => {
	it("leaves a table cell without a marker, or starting with styled text, as written", () => {
		const cells = textOf("| a | b |\n| --- | --- |\n| plain | **[x] bold** |", remarkTaskMarkers);

		expect(cells).toContain('"value":"plain"');
		expect(cells).toContain('"value":"[x] bold"');
	});

	it("leaves a plain list alone, and marks an open task", () => {
		expect(textOf("- plain", remarkTaskMarkers)).toContain('"value":"plain"');
		expect(textOf("- [ ] open", remarkTaskMarkers)).toContain('"value":"☐ open"');
	});

	it("puts the marker before styled words, and never twice", () => {
		expect(textOf("- [x] **bold**", remarkTaskMarkers)).toContain('"value":"✓ "');
		expect(textOf("- [x] ✓ already", remarkTaskMarkers)).toContain('"value":"✓ already"');
	});

	it("leaves a task that starts with a block other than words", () => {
		expect(textOf("- [x]\n  ```\n  code\n  ```", remarkTaskMarkers)).not.toContain("✓");
	});
});
