import { RichTextDocumentSchema, type RichTextLinkMark, type RichTextPlainMark } from "@workspace/shared";

import { createBlockIdFactory, documentToBlocks, withMark } from "../rich-text-editor";

const BOLD: RichTextPlainMark = { type: "bold" };
const OLD_LINK: RichTextLinkMark = { type: "link", attrs: { href: "https://example.com/old" } };
const NEW_LINK: RichTextLinkMark = { type: "link", attrs: { href: "https://example.com/new" } };

describe("withMark", () => {
	it("replaces a mark of the same type (a link's new address) and keeps the others", () => {
		expect(withMark([BOLD, OLD_LINK], NEW_LINK)).toEqual([BOLD, NEW_LINK]);
	});
});

describe("documentToBlocks: kept nodes", () => {
	it("keeps an image as it is, shown but never edited", () => {
		const document = RichTextDocumentSchema.parse({
			type: "doc",
			content: [{ type: "image", attrs: { fileId: "0193f2c4-0000-7000-8000-0000000000a1", alt: "A latte" } }],
		});

		expect(documentToBlocks(document, createBlockIdFactory("i")).map((block) => block.kind)).toEqual(["kept"]);
	});
});
