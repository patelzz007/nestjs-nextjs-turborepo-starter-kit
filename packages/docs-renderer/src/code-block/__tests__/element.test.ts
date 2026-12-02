import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CODE_BLOCK_TYPE_CLASS, docsCodeBlockElement } from "../element";
import type { DocsCodeBlockProps } from "../props";

const PROPS: DocsCodeBlockProps = {
	lines: [{ tokens: [{ content: "const a = 1;" }], number: 1, text: "const a = 1;" }],
	language: "ts",
	title: "a.ts",
	showLineNumbers: false,
	foldable: false,
	maxLines: null,
};

/** The class list of the CodeBlock root (`data-slot="code-block"`). */
function rootClasses(html: string): readonly string[] {
	const match = /<div[^>]*data-slot="code-block"[^>]*class="(?<after>[^"]*)"|<div[^>]*class="(?<before>[^"]*)"[^>]*data-slot="code-block"/.exec(html);
	return (match?.groups?.after ?? match?.groups?.before ?? "").split(" ");
}

describe("docsCodeBlockElement, a long block", () => {
	it("collapses past its line limit and offers the expand button", () => {
		const twoLines: DocsCodeBlockProps = { ...PROPS, lines: [...PROPS.lines, { tokens: [{ content: "b" }], number: 2, text: "b" }], maxLines: 1 };
		const html = renderToStaticMarkup(docsCodeBlockElement(twoLines));
		expect(html).toContain(UI_KIT_LABELS_EN.codeBlock.showMore);
	});
});

describe("docsCodeBlockElement", () => {
	it("sizes code from the docs type scale instead of the component's default", () => {
		const classes = rootClasses(renderToStaticMarkup(docsCodeBlockElement(PROPS)));
		expect(classes).toContain(CODE_BLOCK_TYPE_CLASS);
		// tailwind-merge drops the component's own size token, so only one font-size token remains.
		expect(classes.filter((name) => name.startsWith("[--code-block-font-size:"))).toEqual(["[--code-block-font-size:var(--type-code-block-size)]"]);
	});

	it("speaks the kit's English label pack, supplied by the island's own provider", () => {
		const html = renderToStaticMarkup(docsCodeBlockElement(PROPS));
		expect(html).toContain(`aria-label="${UI_KIT_LABELS_EN.codeBlock.copy}"`);
		expect(html).toContain(`>${UI_KIT_LABELS_EN.codeBlock.wrap}</button>`);
	});

	it("puts the code-theme toggle in the header, with all three states for CSS to pick from", () => {
		const html = renderToStaticMarkup(docsCodeBlockElement(PROPS));
		expect(html).toContain("code-theme-toggle");
		expect([...html.matchAll(/data-code-theme-state="(?<state>[a-z]+)"/gu)].map((match) => match.groups?.state)).toEqual(["site", "light", "dark"]);
		expect(html).toContain('<span class="sr-only">Code theme: </span>Auto');
	});
});
