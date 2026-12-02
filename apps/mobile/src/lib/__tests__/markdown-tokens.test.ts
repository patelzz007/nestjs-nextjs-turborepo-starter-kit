import { openableHref, parseMarkdown, plainTextOf } from "../markdown";

// `marked`'s tokens are a third-party shape the parser validates and then reads defensively, so a
// token missing a field it usually has (or one newer than the app) still draws. The lexer is replaced
// here so each test can hand the parser exactly the tokens it names.

let mockTokens: readonly object[] = [];

jest.mock("marked", () => ({
	lexer: (): readonly object[] => mockTokens,
}));

function parseTokens(tokens: readonly object[]): ReturnType<typeof parseMarkdown> {
	mockTokens = tokens;
	return parseMarkdown("anything");
}

describe("parseMarkdown with tokens missing their usual fields", () => {
	it("reads a paragraph from its raw text, and leaves out one with nothing in it", () => {
		expect(parseTokens([{ type: "paragraph", raw: "Hello" }])).toEqual([{ kind: "paragraph", children: [{ kind: "text", text: "Hello" }] }]);
		expect(parseTokens([{ type: "text", raw: "" }])).toEqual([]);
	});

	it("keeps a heading's level within markdown's six, and gives one with no text no children", () => {
		expect(parseTokens([{ type: "heading", raw: "#" }])).toEqual([{ kind: "heading", level: 1, children: [] }]);
		expect(parseTokens([{ type: "heading", raw: "#", depth: 9, text: "Deep" }])).toEqual([{ kind: "heading", level: 6, children: [{ kind: "text", text: "Deep" }] }]);
	});

	it("reads code from its raw text, with no language when none or an empty one is given", () => {
		expect(parseTokens([{ type: "code", raw: "x = 1", lang: "" }])).toEqual([{ kind: "code", text: "x = 1", language: null }]);
	});

	it("reads an empty quote, list and table", () => {
		expect(parseTokens([{ type: "blockquote", raw: ">" }])).toEqual([{ kind: "quote", blocks: [] }]);
		expect(parseTokens([{ type: "list", raw: "-", start: "" }])).toEqual([{ kind: "list", ordered: false, start: 1, items: [] }]);
		expect(parseTokens([{ type: "table", raw: "|" }])).toEqual([{ kind: "table", header: [], rows: [] }]);
	});

	it("reads a task item without its tick as unticked, and an item with no tokens as empty", () => {
		expect(parseTokens([{ type: "list", raw: "- [ ]", items: [{ type: "list_item", raw: "- [ ]", task: true }] }])).toEqual([
			{ kind: "list", ordered: false, start: 1, items: [{ checked: false, blocks: [] }] },
		]);
	});

	it("shows a block newer than the app as its text, and drops a blank one", () => {
		expect(parseTokens([{ type: "def", raw: "[a]: https://example.com" }])).toEqual([{ kind: "paragraph", children: [{ kind: "text", text: "[a]: https://example.com" }] }]);
		expect(parseTokens([{ type: "def", raw: "  " }])).toEqual([]);
		expect(parseTokens([{ type: "html", raw: "  \n" }])).toEqual([]);
	});

	it("reads the whole text as one paragraph when the lexer's tokens are not the shape it knows", () => {
		mockTokens = [{ type: 1 }];
		expect(parseMarkdown("**odd**")).toEqual([{ kind: "paragraph", children: [{ kind: "text", text: "**odd**" }] }]);
	});
});

describe("parseMarkdown with inline tokens missing their usual fields", () => {
	function inline(tokens: readonly object[]): ReturnType<typeof parseMarkdown> {
		return parseTokens([{ type: "paragraph", raw: "p", tokens }]);
	}

	it("reads text, code and emphasis from their raw text, and empty emphasis as empty", () => {
		expect(
			inline([
				{ type: "escape", raw: "\\*" },
				{ type: "codespan", raw: "`x`" },
				{ type: "strong", raw: "****" },
				{ type: "em", raw: "__" },
				{ type: "del", raw: "~~~~" },
			]),
		).toEqual([
			{
				kind: "paragraph",
				children: [
					{ kind: "text", text: "\\*" },
					{ kind: "code", text: "`x`" },
					{ kind: "strong", children: [] },
					{ kind: "emphasis", children: [] },
					{ kind: "strike", children: [] },
				],
			},
		]);
	});

	it("shows a link or picture with no address as its text, names a bare link by its address, and gives a picture no description", () => {
		expect(
			inline([
				{ type: "text", raw: "see " },
				{ type: "link", raw: "[x]()" },
				{ type: "link", raw: "<https://example.com>", href: "https://example.com" },
				{ type: "image", raw: "![]()" },
			]),
		).toEqual([
			{
				kind: "paragraph",
				children: [
					{ kind: "text", text: "see " },
					{ kind: "text", text: "[x]()" },
					{ kind: "link", href: "https://example.com", children: [{ kind: "text", text: "https://example.com" }] },
					{ kind: "text", text: "![]()" },
				],
			},
		]);
		expect(inline([{ type: "image", raw: "![](a.png)", href: "a.png" }])).toEqual([{ kind: "image", href: "a.png", alt: "", width: null, height: null, link: null }]);
	});

	it("shows inline content newer than the app as its text, and reads text made of nested tokens", () => {
		expect(inline([{ type: "mention", raw: "@ada" }])).toEqual([{ kind: "paragraph", children: [{ kind: "text", text: "@ada" }] }]);
		expect(inline([{ type: "text", raw: "ab", tokens: [{ type: "text", raw: "a", text: "a" }] }])).toEqual([{ kind: "paragraph", children: [{ kind: "text", text: "a" }] }]);
	});

	it("keeps a block of HTML that is not only pictures as a paragraph of its text", () => {
		expect(parseTokens([{ type: "html", raw: "<details>More</details>\n" }])).toEqual([{ kind: "paragraph", children: [{ kind: "text", text: "<details>More</details>" }] }]);
	});
});

describe("plainTextOf every inline kind", () => {
	it("reads text, code, nested emphasis, links, a picture's description and breaks", () => {
		expect(
			plainTextOf([
				{ kind: "text", text: "a" },
				{ kind: "code", text: "b" },
				{ kind: "strong", children: [{ kind: "text", text: "c" }] },
				{ kind: "emphasis", children: [{ kind: "text", text: "d" }] },
				{ kind: "strike", children: [{ kind: "text", text: "e" }] },
				{ kind: "link", href: "https://example.com", children: [{ kind: "text", text: "f" }] },
				{ kind: "image", href: "g.png", alt: "g", width: null, height: null },
				{ kind: "break" },
			]),
		).toBe("abcdefg ");
	});
});

describe("openableHref", () => {
	it("refuses an address in another scheme", () => {
		expect(openableHref("ftp://example.com/file")).toBeNull();
	});
});
