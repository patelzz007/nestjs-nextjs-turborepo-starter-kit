import { assetLink, PAGE_TITLE_TOKEN, pageLink, type SourceAsset, type SourceBody } from "@workspace/docs-content/document";
import type { DocsSyncIssue } from "@workspace/shared";

import { withoutNotionStyle } from "./notion-diagram-style.ts";
import { escapeMarkdownText, inlineMarkdown, linkDestination, normalisePageId, plainText } from "./notion-rich-text.ts";
import type { NotionBlock, NotionBlockTree, NotionFile, RichText } from "./notion-schemas.ts";

/**
 * Notion blocks → Markdown, the versioned support matrix (plan §6, "Block support"). Bump
 * `NOTION_CONVERTER_VERSION` whenever the output for any block changes: every page is then rebuilt. A block
 * this file does not know holds the page back with a message; nothing is silently dropped.
 */

/**
 * 2: a mermaid block loses its Notion style block (`notion-diagram-style.ts`).
 * 3: link addresses are checked and encoded (`linkDestination`), and a bookmark's caption is escaped like any text.
 */
export const NOTION_CONVERTER_VERSION = 3;

const INDENT = "  ";
const QUOTE_PREFIX = "> ";
const FILE_TYPE_HOSTED = "file";
const FILE_TYPE_EXTERNAL = "external";
const HTTPS_PREFIX = "https://";
const UNSAFE_LINK_REASON = "This links to an address the site will not publish (only https, http and mailto links are).";
const UNSAFE_LINK_FIX = "Change the link to an https address, or remove it.";

/** A callout's icon picks its kind; a callout with any other icon is a note. */
const CALLOUT_KINDS: Readonly<Record<string, string>> = {
	ℹ️: "INFO",
	"⚠️": "WARNING",
	"⛔": "DANGER",
	"✅": "TIP",
};
const DEFAULT_CALLOUT_KIND = "NOTE";

/** Notion's language names that differ from the highlighter's. */
const CODE_LANGUAGES: Readonly<Record<string, string>> = {
	"plain text": "text",
	shell: "bash",
	"c++": "cpp",
	"c#": "csharp",
	"java/c/c++/c#": "java",
};

const EQUATION_FIX = "Replace the equation with an image or text: the site does not draw maths yet.";
/** Why each unsupported block is held back, and what the writer can do. */
const UNSUPPORTED_FIXES: Readonly<Record<string, string>> = {
	column_list: "Stack the columns one after another.",
	synced_block: "Replace the synced block with plain content.",
	child_page: "Make it its own page in the Published database, and link to it.",
	child_database: "Replace the database with a table.",
	link_to_database: "Replace the database with a table.",
	embed: "Replace the embed with a link.",
	video: "Link to the video instead.",
	audio: "Link to the audio instead.",
	file: "Link to the file instead.",
	pdf: "Link to the PDF instead.",
	equation: EQUATION_FIX,
	breadcrumb: "Remove the breadcrumb: the site draws its own.",
	table_of_contents: "Remove it: the site draws its own table of contents.",
};
const DEFAULT_UNSUPPORTED_FIX = "Replace this block with text, a list, a table or an image.";

/**
 * One page's conversion: the Markdown plus the assets, links and issues found on the way.
 *
 * **Design:** Collecting Parameter — every block method reports into the same lists; one method per block type (SRP).
 */
class Conversion {
	public readonly assets: SourceAsset[] = [];
	public readonly links: string[] = [];
	public readonly issues: DocsSyncIssue[] = [];

	/**
	 * Blocks as Markdown. Consecutive list items stay together; other blocks are separated by a blank line.
	 *
	 * **Design:** the recursive entry point; numbering restarts after any non-numbered block.
	 */
	public blocks(trees: readonly NotionBlockTree[]): string {
		const parts: string[] = [];
		let number = 0;
		let previousType: string | null = null;
		for (const tree of trees) {
			const { type } = tree.block;
			number = type === "numbered_list_item" ? number + 1 : 0;
			const text = this.block(tree, number);
			if (text === null) {
				continue;
			}
			const tight = isListItem(type) && previousType === type;
			parts.push(tight ? `\n${text}` : `${parts.length === 0 ? "" : "\n\n"}${text}`);
			previousType = type;
		}
		return parts.join("");
	}

	/**
	 * One block as Markdown, or `null` when it adds nothing (empty, or held back with an issue).
	 *
	 * **Design:** a dispatcher over the block type; anything unknown is reported, never dropped silently.
	 */
	private block(tree: NotionBlockTree, number: number): string | null {
		const { block, children } = tree;
		switch (block.type) {
			case "paragraph":
				return this.textWithChildren(block, block.paragraph?.rich_text, children);
			case "heading_1":
				return this.heading(block, block.heading_1?.rich_text, 1, block.heading_1?.is_toggleable);
			case "heading_2":
				return this.heading(block, block.heading_2?.rich_text, 2, block.heading_2?.is_toggleable);
			case "heading_3":
				return this.heading(block, block.heading_3?.rich_text, 3, block.heading_3?.is_toggleable);
			case "heading_4":
				return this.heading(block, block.heading_4?.rich_text, 4, block.heading_4?.is_toggleable);
			case "bulleted_list_item":
				return this.listItem(block, "- ", block.bulleted_list_item?.rich_text, children);
			case "numbered_list_item":
				return this.listItem(block, `${String(number)}. `, block.numbered_list_item?.rich_text, children);
			case "to_do":
				return this.listItem(block, block.to_do?.checked === true ? "- [x] " : "- [ ] ", block.to_do?.rich_text, children);
			case "quote":
				return this.quoted(this.withChildren(this.inline(block, block.quote?.rich_text), children));
			case "callout":
				return this.callout(block, children);
			case "toggle":
				return this.toggle(block, children);
			case "code":
				return this.code(block);
			case "divider":
				return "---";
			case "table":
				return this.table(block, children);
			case "image":
				return this.image(block);
			case "bookmark":
				return this.bookmark(block);
			case "link_to_page":
				return this.linkToPage(block);
			default:
				return this.unsupported(block);
		}
	}

	/**
	 * A block's rich text as inline Markdown, collecting its page links and flagging equations.
	 *
	 * **Design:** the one place rich text is converted inside a block.
	 */
	private inline(block: NotionBlock, items: readonly RichText[] | undefined): string {
		const result = inlineMarkdown(items ?? []);
		this.links.push(...result.links);
		if (result.hasEquation) {
			this.issues.push({ blockId: block.id, blockType: "equation", reason: "This text holds an equation.", fix: EQUATION_FIX });
		}
		if (result.hasUnsafeLink) {
			this.issues.push({ blockId: block.id, blockType: block.type, reason: UNSAFE_LINK_REASON, fix: UNSAFE_LINK_FIX });
		}
		return result.markdown;
	}

	/**
	 * Text followed by its nested blocks, a blank line apart.
	 *
	 * **Design:** shared by paragraphs, quotes and callouts (DRY).
	 */
	private withChildren(text: string, children: readonly NotionBlockTree[]): string {
		const nested = this.blocks(children);
		if (nested.length === 0) {
			return text;
		}
		return text.length === 0 ? nested : `${text}\n\n${nested}`;
	}

	/**
	 * A paragraph with its children, or `null` when both are empty.
	 *
	 * **Design:** empty paragraphs add no blank lines.
	 */
	private textWithChildren(block: NotionBlock, items: readonly RichText[] | undefined, children: readonly NotionBlockTree[]): string | null {
		const text = this.withChildren(this.inline(block, items), children);
		return text.length === 0 ? null : text;
	}

	/**
	 * A heading at `level`; a toggle heading is reported (its hidden content has no Markdown form).
	 *
	 * **Design:** one method for every heading level.
	 */
	private heading(block: NotionBlock, items: readonly RichText[] | undefined, level: number, isToggleable: boolean | undefined): string {
		if (isToggleable === true) {
			this.issues.push({
				blockId: block.id,
				blockType: block.type,
				reason: "This heading is a toggle.",
				fix: "Turn off the toggle, or put a toggle block under a plain heading.",
			});
		}
		return `${"#".repeat(level)} ${this.inline(block, items)}`;
	}

	/**
	 * A list item with its marker, nested blocks indented under it.
	 *
	 * **Design:** one method for bullets, numbers and to-dos (the marker is the variation).
	 */
	private listItem(block: NotionBlock, marker: string, items: readonly RichText[] | undefined, children: readonly NotionBlockTree[]): string {
		const text = this.inline(block, items);
		const nested = this.blocks(children);
		const pad = " ".repeat(marker.startsWith("- [") ? INDENT.length : marker.length);
		return nested.length === 0 ? `${marker}${text}` : `${marker}${text}\n\n${indented(nested, pad)}`;
	}

	/**
	 * Text as a Markdown block quote (every line prefixed).
	 *
	 * **Design:** pure helper shared by quotes and callouts.
	 */
	private quoted(text: string): string {
		return text
			.split("\n")
			.map((line) => (line.length === 0 ? ">" : `${QUOTE_PREFIX}${line}`))
			.join("\n");
	}

	/**
	 * A callout as a `[!KIND]` quote, the kind chosen by its emoji.
	 *
	 * **Design:** a lookup table maps emoji to kinds (OCP: a new kind is a row).
	 */
	private callout(block: NotionBlock, children: readonly NotionBlockTree[]): string {
		const emoji = block.callout?.icon?.emoji ?? "";
		const kind = CALLOUT_KINDS[emoji] ?? DEFAULT_CALLOUT_KIND;
		return this.quoted(`[!${kind}]\n${this.withChildren(this.inline(block, block.callout?.rich_text), children)}`);
	}

	/**
	 * A toggle as `<details><summary>`.
	 *
	 * **Design:** maps to the HTML element Markdown allows.
	 */
	private toggle(block: NotionBlock, children: readonly NotionBlockTree[]): string {
		return `<details>\n<summary>${this.inline(block, block.toggle?.rich_text)}</summary>\n\n${this.blocks(children)}\n\n</details>`;
	}

	/**
	 * A code block as a fence longer than any backtick run inside it, with its caption as `title`.
	 *
	 * **Design:** the fence can never be closed early by the code it holds.
	 */
	private code(block: NotionBlock): string {
		const language = (block.code?.language ?? "").toLowerCase();
		const fenceLanguage = CODE_LANGUAGES[language] ?? language;
		const text = plainText(block.code?.rich_text ?? []);
		// Notion's colours for a flowchart are not the page's: the site colours diagrams itself.
		const source = fenceLanguage === "mermaid" ? withoutNotionStyle(text) : text;
		const title = plainText(block.code?.caption ?? []).replaceAll('"', "'");
		const longestRun = Math.max(0, ...(source.match(/`+/gu) ?? []).map((run) => run.length));
		const fence = "`".repeat(Math.max(MIN_FENCE_LENGTH, longestRun + 1));
		return `${fence}${fenceLanguage}${title.length === 0 ? "" : ` title="${title}"`}\n${source}\n${fence}`;
	}

	/**
	 * A table as a GFM table, every row padded to the table's width (the first row is the header).
	 *
	 * **Design:** rows are padded so a short row never breaks the table.
	 */
	private table(block: NotionBlock, children: readonly NotionBlockTree[]): string {
		const width = block.table?.table_width ?? 0;
		const rows = children.map((child) => (child.block.table_row?.cells ?? []).map((cell) => this.inline(child.block, cell).replace(/\n/gu, " ")));
		const padded = rows.map((row) => Array.from(new Array<string>(width).keys(), (index) => row[index] ?? ""));
		const [header = new Array<string>(width).fill(""), ...body] = padded;
		const line = (cells: readonly string[]): string => `| ${cells.join(" | ")} |`;
		return [line(header), line(header.map(() => "---")), ...body.map(line)].join("\n");
	}

	/**
	 * An image with its caption as alt text.
	 *
	 * **Design:** the target is decided by {@link Conversion.imageTarget}.
	 */
	private image(block: NotionBlock): string | null {
		const { image } = block;
		if (image === undefined) {
			return this.unsupported(block);
		}
		const alt = plainText(image.caption ?? []).replace(/[[\]]/gu, "");
		const target = this.imageTarget(block, image);
		return target === null ? null : `![${alt}](${target})`;
	}

	/**
	 * Where an image points: an asset placeholder for an uploaded file, the URL for an https link; anything else is
	 * reported.
	 *
	 * **Design:** security — only https external images; uploads go through the locked downloader.
	 */
	private imageTarget(block: NotionBlock, image: NotionFile): string | null {
		if (image.type === FILE_TYPE_HOSTED && image.file !== undefined) {
			this.assets.push({ assetKey: block.id, url: image.file.url });
			return assetLink(block.id);
		}
		const external = image.type === FILE_TYPE_EXTERNAL && image.external?.url.startsWith(HTTPS_PREFIX) === true ? linkDestination(image.external.url) : null;
		if (external !== null) {
			return external;
		}
		this.issues.push({ blockId: block.id, blockType: block.type, reason: "This image is not a file or an https link.", fix: "Upload the image again." });
		return null;
	}

	/**
	 * A bookmark as a link, its caption (or URL) as the text; an address the site will not publish is reported.
	 *
	 * **Design:** security — the address goes through {@link linkDestination} and the text is escaped.
	 */
	private bookmark(block: NotionBlock): string | null {
		const { bookmark } = block;
		if (bookmark === undefined) {
			return this.unsupported(block);
		}
		const destination = linkDestination(bookmark.url);
		if (destination === null) {
			this.issues.push({ blockId: block.id, blockType: block.type, reason: UNSAFE_LINK_REASON, fix: UNSAFE_LINK_FIX });
			return null;
		}
		const caption = this.inline(block, bookmark.caption);
		return `[${caption.length === 0 ? escapeMarkdownText(bookmark.url) : caption}](${destination})`;
	}

	/**
	 * A link to another page, as placeholders the engine resolves to its path and title.
	 *
	 * **Design:** links by page id, never by title or slug (sync invariant 2).
	 */
	private linkToPage(block: NotionBlock): string | null {
		const pageId = block.link_to_page?.page_id;
		if (pageId === undefined) {
			return this.unsupported(block);
		}
		const id = normalisePageId(pageId);
		this.links.push(id);
		return `[${PAGE_TITLE_TOKEN}](${pageLink(id)})`;
	}

	/**
	 * Reports a block that cannot be published, with a fix for its type.
	 *
	 * **Design:** the page is held back rather than published with content missing.
	 */
	private unsupported(block: NotionBlock): null {
		this.issues.push({
			blockId: block.id,
			blockType: block.type,
			reason: `A ${block.type.replaceAll("_", " ")} block cannot be published yet.`,
			fix: UNSUPPORTED_FIXES[block.type] ?? DEFAULT_UNSUPPORTED_FIX,
		});
		return null;
	}
}

const MIN_FENCE_LENGTH = 3;

/**
 * Whether a block type is a list item (kept tight with its neighbours).
 *
 * **Design:** pure predicate.
 */
function isListItem(type: string): boolean {
	return type === "bulleted_list_item" || type === "numbered_list_item" || type === "to_do";
}

/**
 * Every non-empty line prefixed with `pad`.
 *
 * **Design:** pure helper for nested list content.
 */
function indented(text: string, pad: string): string {
	return text
		.split("\n")
		.map((line) => (line.length === 0 ? line : `${pad}${line}`))
		.join("\n");
}

/**
 * A page's blocks as a source body: Markdown, the files to download, the pages it links to, and any issues.
 *
 * **How to use:** `convertBlocks(await client.blockTree(pageId))`.
 * **Where to use:** `NotionSource.read`; tests.
 * **Design:** Facade over the {@link Conversion} object; links de-duplicated.
 */
export function convertBlocks(trees: readonly NotionBlockTree[]): SourceBody {
	const conversion = new Conversion();
	const markdown = conversion.blocks(trees);
	return { markdown, assets: conversion.assets, links: [...new Set(conversion.links)], issues: conversion.issues };
}
