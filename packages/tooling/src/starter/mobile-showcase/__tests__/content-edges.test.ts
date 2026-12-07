import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { fencedBlocksOf, faqOf, listItemsOf, sectionsOf } from "../../../showcase-core/index.ts";
import { readComponentContent } from "../content.ts";
import type { ComponentFeatures } from "../features.ts";
import type { ShowcaseLayout } from "../layout.ts";

function layoutAt(appRoot: string): ShowcaseLayout {
	return {
		appRoot,
		examplesDir: "examples",
		generatedDir: "generated",
		kitDir: "kit",
		kitAlias: "@kit/",
		tsconfig: "tsconfig.json",
		anchorOf: (label: string): string => label.toLowerCase(),
		fences: { api: "showcase-api", example: "showcase-example" },
	};
}

describe("sectionsOf", () => {
	it("skips blank lines before the first heading, and keeps a heading inside a longer fence as code", () => {
		const markdown = ["", "## Usage", "````md", "```", "## Not a heading", "```", "````", "## Next"].join("\n");

		expect(sectionsOf(markdown, "x.md").map((section) => section.title)).toEqual(["Usage", "Next"]);
	});
});

describe("listItemsOf", () => {
	it("joins an indented line to the item above it", () => {
		expect(listItemsOf({ title: "Notes", lines: ["- one", "  more of one", "- two"] }, "x.md")).toEqual(["one more of one", "two"]);
	});

	it("refuses an indented line with no item above it, and an empty list", () => {
		expect(() => listItemsOf({ title: "Notes", lines: ["  orphan"] }, "x.md")).toThrow('"## Notes" holds only "- " list items, found:   orphan');
		expect(() => listItemsOf({ title: "Notes", lines: [""] }, "x.md")).toThrow('"## Notes" is empty');
	});
});

describe("faqOf", () => {
	it("names the question without an answer, and refuses an FAQ without questions", () => {
		expect(() => faqOf({ title: "Frequently asked questions", lines: ["### Why?", "", "### How?", "Like this."] }, "x.md")).toThrow(
			'every FAQ question needs an answer ("Why?")',
		);
		expect(() => faqOf({ title: "Frequently asked questions", lines: [""] }, "x.md")).toThrow("every FAQ question needs an answer");
	});
});

describe("fencedBlocksOf", () => {
	it("keeps a block's own inner fences, and leaves out blocks of other languages", () => {
		const markdown = ["````showcase-example", "```ts", "inner", "```", "````", "```other", "x", "```"].join("\n");

		expect(fencedBlocksOf(markdown, "showcase-example")).toEqual(["```ts\ninner\n```"]);
	});
});

describe("readComponentContent", () => {
	it("has no content while a component has neither file, and fails while it has only one", () => {
		const appRoot = mkdtempSync(path.join(tmpdir(), "showcase-content-"));
		const component: ComponentFeatures = { slug: "banner", features: [], guidelines: [] };
		expect(readComponentContent(layoutAt(appRoot), component)).toBeNull();

		mkdirSync(path.join(appRoot, "examples/banner"), { recursive: true });
		writeFileSync(path.join(appRoot, "examples/banner/docs.md"), "## Docs\n");
		expect(() => readComponentContent(layoutAt(appRoot), component)).toThrow("ENOENT");
	});
});
