// A diagram the parser fails on with an error of its own making (not a PeleError, so no line inside the diagram):
// the build error still names the fence's line in the Markdown file.
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it, vi } from "vitest";

import { remarkDiagrams } from "../remark-plugins";

vi.mock("pele", async (importOriginal) => ({
	...(await importOriginal<typeof import("pele")>()),
	parse: (): ReturnType<(typeof import("pele"))["parse"]> => {
		throw new Error("parser state corrupted");
	},
}));

describe("remarkDiagrams, an internal parser failure", () => {
	it("names the fence's line", () => {
		const tree = unified().use(remarkParse).use(remarkGfm).parse("Intro\n\n```mermaid\ngraph TD\n```");

		expect(() => {
			remarkDiagrams()(tree);
		}).toThrow("Diagram at line 3 does not parse: parser state corrupted");
	});
});
