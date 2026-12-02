import { RichTextDocumentSchema, type RichTextDocument } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { escapeHtml, renderRichTextHtml, renderRichTextPlain, renderRichTextPreview } from "../render-rich-text";

const HREF = "https://kopi.example.com/order";

/** Every node and mark a broadcast body may hold, parsed by the shared allowlist like a real one. */
const EVERYTHING: RichTextDocument = RichTextDocumentSchema.parse({
	type: "doc",
	content: [
		{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Weekend <specials>" }] },
		{ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Small print" }] },
		{
			type: "paragraph",
			content: [
				{ type: "text", text: "Bold", marks: [{ type: "bold" }] },
				{ type: "text", text: " italic", marks: [{ type: "italic" }] },
				{ type: "text", text: " under", marks: [{ type: "underline" }] },
				{ type: "text", text: " struck", marks: [{ type: "strike" }] },
				{ type: "text", text: " code", marks: [{ type: "code" }] },
				{ type: "hardBreak" },
				{ type: "text", text: "Order here", marks: [{ type: "link", attrs: { href: HREF } }] },
			],
		},
		{ type: "paragraph" },
		{ type: "codeBlock", attrs: { language: "text" }, content: [{ type: "text", text: "KOPI50" }] },
		{ type: "codeBlock", attrs: { language: "text" } },
		{ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Latte" }] }] }] },
		{ type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Mocha" }] }] }] },
		{ type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Tea" }] }] }] },
		{ type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "Best in town" }] }] },
		{ type: "horizontalRule" },
		{ type: "image", attrs: { fileId: "0193f2c4-0000-7000-8000-0000000000f1", alt: "Our latte" } },
		{ type: "callToAction", attrs: { label: "Order now", href: HREF } },
		{
			type: "table",
			content: [
				{
					type: "tableRow",
					content: [
						{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Drink" }] }] },
						{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Price" }] }] },
					],
				},
				{
					type: "tableRow",
					content: [
						{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Latte" }] }] },
						{ type: "tableCell", content: [{ type: "paragraph" }] },
					],
				},
			],
		},
		{
			type: "table",
			content: [
				{
					type: "tableRow",
					content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "No header" }] }] }],
				},
			],
		},
	],
});

/** The same body once the server filled in the picture's public address. */
const WITH_PICTURE: RichTextDocument = {
	...EVERYTHING,
	content: EVERYTHING.content.map((block) => (block.type === "image" ? { ...block, attrs: { ...block.attrs, src: "https://files.example.com/latte.jpg" } } : block)),
};

describe("escapeHtml", () => {
	it("escapes every character that could break out of HTML text or an attribute", () => {
		expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
	});
});

describe("renderRichTextHtml", () => {
	const html = renderRichTextHtml(EVERYTHING);

	it("draws headings at their level and escapes their text", () => {
		expect(html).toContain('<h2 style="margin: 8px 0 12px 0; font-size: 20px; line-height: 1.3;">Weekend &lt;specials&gt;</h2>');
		expect(html).toContain("font-size: 17px");
	});

	it("draws an empty heading as an empty element", () => {
		const empty = RichTextDocumentSchema.parse({ type: "doc", content: [{ type: "heading", attrs: { level: 3 } }] });

		expect(renderRichTextHtml(empty)).toBe('<h3 style="margin: 8px 0 12px 0; font-size: 17px; line-height: 1.3;"></h3>');
	});

	it("escapes every character HTML gives meaning to, ampersands only once", () => {
		expect(escapeHtml(`Tom & "Jerry's" <b>&amp;</b>`)).toBe("Tom &amp; &quot;Jerry&#39;s&quot; &lt;b&gt;&amp;amp;&lt;/b&gt;");
	});

	it("draws every mark, a line break, and a link with its host beside it", () => {
		for (const tag of ["<strong>Bold</strong>", "<em> italic</em>", "<u> under</u>", "<s> struck</s>", " code</code>", "<br>"]) {
			expect(html).toContain(tag);
		}
		expect(html).toContain(`<a href="${HREF}"`);
		expect(html).toContain("(kopi.example.com)");
	});

	it("draws code, lists, a quote, a rule, a picture with a public address and leaves out one without", () => {
		expect(html).toContain(">KOPI50</pre>");
		expect(html).toContain("<ul");
		expect(html).toContain("<ol");
		expect(html).toContain("<blockquote");
		expect(html).toContain("<hr");
		expect(renderRichTextHtml(WITH_PICTURE)).toContain('src="https://files.example.com/latte.jpg" alt="Our latte"');
		expect(html).not.toContain("Our latte");
	});

	it("draws the call to action as a button with its host, and tables with header and body cells", () => {
		expect(html).toContain(">Order now</a>");
		expect(html).toContain("<th style=");
		expect(html).toContain("<td style=");
	});
});

describe("renderRichTextPlain", () => {
	const plain = renderRichTextPlain(EVERYTHING);

	it("writes text with links spelled out and line breaks kept", () => {
		expect(plain).toContain("Bold italic under struck code\nOrder here (https://kopi.example.com/order)");
	});

	it("bullets and numbers lists from their start, quotes, and rules", () => {
		expect(plain).toContain("• Latte");
		expect(plain).toContain("3. Mocha");
		expect(plain).toContain("1. Tea");
		expect(plain).toContain("> Best in town");
		expect(plain).toContain("———");
	});

	it("writes a picture's alt text, the call to action with its address, and tables as label: value lines", () => {
		expect(plain).toContain("Our latte");
		expect(plain).toContain("Order now: https://kopi.example.com/order");
		expect(plain).toContain("Drink: Latte\nPrice: ");
		expect(plain).toContain("No header");
	});

	it("drops blocks with no text at all", () => {
		expect(plain).not.toMatch(/\n\n\n/u);
	});
});

describe("renderRichTextPreview", () => {
	it("flattens the text to one line, cut with an ellipsis past the limit", () => {
		const preview = renderRichTextPreview(EVERYTHING, 40);
		expect(preview).toHaveLength(40);
		expect(preview.endsWith("…")).toBe(true);
		expect(preview).not.toContain("\n");
	});

	it("keeps a short body whole", () => {
		const short = RichTextDocumentSchema.parse({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi there" }] }] });
		expect(renderRichTextPreview(short)).toBe("Hi there");
	});
});
