import {
	CodeBlock,
	CodeBlockCopyButton,
	CodeBlockExpandButton,
	CodeBlockHeader,
	CodeBlockLanguage,
	CodeBlockTitle,
	CodeBlockWrapToggle,
} from "@workspace/ui/components/code-block";
import { UiKitLabelsProvider } from "@workspace/ui/components/ui-kit-labels-provider";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { createElement, type ReactElement } from "react";

import { codeThemeToggleElement } from "./code-theme-toggle";
import type { DocsCodeBlockProps } from "./props";

/**
 * Overrides the CodeBlock's own `--code-block-font-size` token (13px) with the
 * docs' code size, so fenced code matches inline code in the prose around it.
 */
export const CODE_BLOCK_TYPE_CLASS = "[--code-block-font-size:var(--type-code-block-size)]";

/**
 * The docs' composition of the `@workspace/ui` CodeBlock (the ReUI port):
 * header with title · language · code theme · wrap · copy, line numbers, folding, and
 * "Show more" for long blocks. Used for BOTH the build-time render and the
 * browser hydration, so the two trees are identical by construction.
 *
 * Each block is its own React root (an island), so there is no app root to
 * mount the kit's label provider: every island carries one, with the English
 * pack the docs are written in. The provider renders no DOM, so the
 * server-rendered and hydrated trees still match.
 *
 * **How to use:** `renderToString(docsCodeBlockElement(props))` at build time; `hydrateRoot(root, docsCodeBlockElement(props))` in the browser.
 * **Where to use:** `renderCodeBlockIsland` and the docs app's hydration script.
 * **Design:** one element factory for both sides (DRY), so hydration can never mismatch.
 */
export function docsCodeBlockElement(props: DocsCodeBlockProps): ReactElement {
	const header = createElement(
		CodeBlockHeader,
		null,
		props.title === null ? null : createElement(CodeBlockTitle, null, props.title),
		props.language.length === 0 ? null : createElement(CodeBlockLanguage, null, props.language),
		createElement(
			"div",
			{ className: "ms-auto flex items-center gap-1" },
			codeThemeToggleElement(),
			createElement(CodeBlockWrapToggle, null),
			createElement(CodeBlockCopyButton, null),
		),
	);
	const block = createElement(
		CodeBlock,
		{
			lines: props.lines,
			language: props.language,
			showLineNumbers: props.showLineNumbers,
			foldable: props.foldable,
			label: props.title ?? props.language,
			// The docs' type scale sets the code size (`--type-code-block-size` in src/styles/global.css).
			className: CODE_BLOCK_TYPE_CLASS,
			// Only long blocks collapse; the prop is omitted (not `undefined`) otherwise.
			...(props.maxLines === null ? {} : { maxLines: props.maxLines }),
		},
		header,
		props.maxLines === null ? null : createElement(CodeBlockExpandButton, null),
	);
	return createElement(UiKitLabelsProvider, { labels: UI_KIT_LABELS_EN, children: block });
}
