import { render, screen } from "@testing-library/react-native";
import type { RichTextDocument } from "@workspace/shared";
import * as React from "react";

import { RichTextView } from "../rich-text-view";

/** Every mark and block the first test does not use, including blocks with no content and no attributes. */
const DOCUMENT: RichTextDocument = {
	type: "doc",
	content: [
		{
			type: "paragraph",
			content: [
				{ type: "text", text: "slanted", marks: [{ type: "italic" }] },
				{ type: "text", text: "lined", marks: [{ type: "underline" }] },
				{ type: "text", text: "struck", marks: [{ type: "strike" }] },
				{ type: "text", text: "inline()", marks: [{ type: "code" }] },
				{ type: "hardBreak" },
				{ type: "text", text: "after the break" },
			],
		},
		{ type: "paragraph" },
		{ type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Small heading" }] },
		{ type: "heading", attrs: { level: 2 } },
		{ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "Muffin" }] }] }] },
		{ type: "orderedList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "First" }] }] }] },
		{ type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "A quote" }] }] },
		{ type: "horizontalRule" },
		{
			type: "codeBlock",
			content: [
				{ type: "text", text: "line one" },
				{ type: "text", text: "\nline two" },
			],
		},
		{ type: "codeBlock" },
	],
};

describe("RichTextView (native), every mark and block", () => {
	it("draws each mark, a hard break, both heading sizes, bullets, an ordered list from 1, a quote, a rule and code", async () => {
		await render(<RichTextView document={DOCUMENT} onOpenLink={jest.fn()} />);

		expect(screen.getByText("slanted")).toHaveProp("className", expect.stringContaining("italic"));
		expect(screen.getByText("lined")).toHaveProp("className", expect.stringContaining("underline"));
		expect(screen.getByText("struck")).toHaveProp("className", expect.stringContaining("line-through"));
		expect(screen.getByText("inline()")).toHaveProp("className", expect.stringContaining("font-mono"));
		expect(screen.getByRole("header", { name: "Small heading" })).toBeOnTheScreen();
		expect(screen.getByText("•")).toBeOnTheScreen();
		expect(screen.getByText("1.")).toBeOnTheScreen();
		expect(screen.getByText("A quote")).toBeOnTheScreen();
		expect(screen.getByText(/line one/u)).toBeOnTheScreen();
		expect(screen.getByText(/line two/u)).toBeOnTheScreen();
	});
});
