import { pageLink } from "@workspace/docs-content/document";

import type { RichText } from "./notion-schemas.ts";

/**
 * Rich text → inline Markdown. Everything the text says is escaped, so a writer's `*` stays a `*`; a link's address
 * is checked and encoded, because the site renders raw HTML and an address the writer chose must not be able to
 * end the link and start markup.
 */

export interface InlineResult {
	readonly markdown: string;
	/** The ids of the Notion pages linked from this text. */
	readonly links: readonly string[];
	/** Set when the text holds something the site cannot draw. */
	readonly hasEquation: boolean;
	/** Set when the text links to an address the site will not publish (not https, http or mailto). */
	readonly hasUnsafeLink: boolean;
}

const SPECIAL_CHARACTERS = /[\\`*_[\]<>~|]/gu;
const LINE_BREAK = /\n/gu;
const HARD_BREAK = "\\\n";
const PAGE_ID_PATTERN = /(?<id>[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[?#].*)?$/iu;
const NOTION_HOSTS: ReadonlySet<string> = new Set(["www.notion.so", "notion.so", "app.notion.com"]);
/** The schemes a published link may use. */
const SAFE_LINK_PROTOCOLS: ReadonlySet<string> = new Set(["https:", "http:", "mailto:"]);
/** Characters that end a Markdown link destination or start markup: each is percent-encoded. */
const DESTINATION_SPECIAL_CHARACTERS = /[ \t\n\r<>()\\]/gu;
/** Percent-encoding writes each byte as two upper-case hex digits. */
const HEX_RADIX = 16;
const HEX_DIGITS_PER_BYTE = 2;
const UTF8 = new TextEncoder();

/**
 * A character percent-encoded byte by byte (`(` → `%28`).
 *
 * **Design:** pure, total (any character), so no lookup can miss.
 */
function percentEncoded(character: string): string {
	return Array.from(UTF8.encode(character), (byte) => `%${byte.toString(HEX_RADIX).toUpperCase().padStart(HEX_DIGITS_PER_BYTE, "0")}`).join("");
}

/**
 * Text with every Markdown-special character escaped and line breaks kept as hard breaks.
 *
 * **How to use:** `` `[${escapeMarkdownText(url)}](…)` ``.
 * **Where to use:** anywhere Notion text becomes Markdown text.
 * **Design:** security — writer text can never become markup (the site renders raw HTML).
 */
export function escapeMarkdownText(text: string): string {
	return text.replace(SPECIAL_CHARACTERS, "\\$&").replace(LINE_BREAK, HARD_BREAK);
}

/**
 * The address as a safe Markdown link destination, or `null` when it is not an absolute https, http or mailto URL.
 * The address is otherwise kept as written, so the output only changes where it has to.
 *
 * **How to use:** `const destination = linkDestination(href); if (destination === null) { …report… }`.
 * **Where to use:** every link, bookmark and external image the converter writes.
 * **Design:** security — an allow-list of schemes plus encoding of the characters that would end the destination.
 */
export function linkDestination(href: string): string | null {
	if (!URL.canParse(href) || !SAFE_LINK_PROTOCOLS.has(new URL(href).protocol)) {
		return null;
	}
	return href.replace(DESTINATION_SPECIAL_CHARACTERS, percentEncoded);
}

/**
 * A code span long enough to hold any backticks inside it.
 *
 * **Design:** pure; the span can never be closed early by its own text.
 */
function codeSpan(text: string): string {
	const longest = Math.max(0, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
	const fence = "`".repeat(longest + 1);
	return longest > 0 ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`;
}

/**
 * Wraps text in a marker, keeping its outer spaces outside: `**word **` is not bold in Markdown.
 *
 * **Design:** pure helper shared by bold, italic and strikethrough.
 */
function wrap(text: string, marker: string): string {
	// `trim` drops exactly what `\s` matches, so the outer spaces are whatever it removed at each end.
	const leading = text.slice(0, text.length - text.trimStart().length);
	const trailing = text.slice(text.trimEnd().length);
	const core = text.trim();
	return core.length === 0 ? text : `${leading}${marker}${core}${marker}${trailing}`;
}

/**
 * The Notion page an address points at, as a dashed id; null when it points anywhere else.
 *
 * **How to use:** `notionPageIdOf("/Setup-1111…")` → the dashed id.
 * **Where to use:** link conversion; the import's link mapping.
 * **Design:** pure; only Notion's own hosts count, so an outside URL that merely contains an id is not a page link.
 */
export function notionPageIdOf(href: string): string | null {
	let url: URL | null = null;
	if (href.startsWith("/")) {
		url = new URL(href, "https://www.notion.so");
	} else if (URL.canParse(href)) {
		url = new URL(href);
	}
	if (url === null || !NOTION_HOSTS.has(url.hostname)) {
		return null;
	}
	const id = PAGE_ID_PATTERN.exec(url.pathname)?.groups?.id;
	return id === undefined ? null : normalisePageId(id);
}

const COMPACT_ID_LENGTH = 32;
const ID_GROUPS = /^(?<a>.{8})(?<b>.{4})(?<c>.{4})(?<d>.{4})(?<e>.{12})$/u;

/**
 * Notion writes ids with and without dashes; the API's dashed form is the identity.
 *
 * **How to use:** `normalisePageId(id)` before comparing or storing an id.
 * **Where to use:** every place a page id enters the sync.
 * **Design:** pure canonicalisation (one identity per page, sync invariant 2).
 */
export function normalisePageId(id: string): string {
	const lower = id.toLowerCase();
	return lower.length === COMPACT_ID_LENGTH ? lower.replace(ID_GROUPS, "$<a>-$<b>-$<c>-$<d>-$<e>") : lower;
}

/**
 * One rich-text item's text with its code, strikethrough, italic and bold styling.
 *
 * **Design:** pure; styles applied innermost first so the markers nest correctly.
 */
function styled(item: RichText): string {
	const { bold, italic, strikethrough, code } = item.annotations;
	let text = code ? codeSpan(item.plain_text) : escapeMarkdownText(item.plain_text);
	if (strikethrough) {
		text = wrap(text, "~~");
	}
	if (italic) {
		text = wrap(text, "*");
	}
	return bold ? wrap(text, "**") : text;
}

/** One rich-text item as Markdown, with the pages it links to and whether its link was refused. */
interface Piece {
	readonly markdown: string;
	readonly links: readonly string[];
	readonly unsafeLink: boolean;
}

/**
 * One rich-text item as Markdown: a page mention or Notion page link becomes a page link, any other link is kept only
 * when {@link linkDestination} accepts it (otherwise the text stays and the link is reported).
 *
 * **Design:** pure; every link decision for inline text in one place.
 */
function piece(item: RichText): Piece {
	const text = styled(item);
	if (item.mention?.page !== undefined) {
		const id = normalisePageId(item.mention.page.id);
		return { markdown: `[${text}](${pageLink(id)})`, links: [id], unsafeLink: false };
	}
	const href = item.href ?? item.mention?.link_preview?.url ?? null;
	if (href === null) {
		return { markdown: text, links: [], unsafeLink: false };
	}
	const pageId = notionPageIdOf(href);
	if (pageId !== null) {
		return { markdown: `[${text}](${pageLink(pageId)})`, links: [pageId], unsafeLink: false };
	}
	const destination = linkDestination(href);
	return destination === null ? { markdown: text, links: [], unsafeLink: true } : { markdown: `[${text}](${destination})`, links: [], unsafeLink: false };
}

/**
 * A run of rich text as one line of Markdown, with the pages it links to and what the site cannot publish.
 *
 * **How to use:** `inlineMarkdown(block.paragraph.rich_text)`.
 * **Where to use:** the block converter, for every block that holds text.
 * **Design:** pure; reports problems as flags so the caller decides how to hold the page back.
 */
export function inlineMarkdown(items: readonly RichText[]): InlineResult {
	const pieces = items.map(piece);
	return {
		markdown: pieces.map((item) => item.markdown).join(""),
		links: pieces.flatMap((item) => item.links),
		hasEquation: items.some((item) => item.type === "equation"),
		hasUnsafeLink: pieces.some((item) => item.unsafeLink),
	};
}

/**
 * The words of a run of rich text, with no Markdown.
 *
 * **How to use:** `plainText(block.code.rich_text)`.
 * **Where to use:** code blocks, captions, titles — where text is not Markdown.
 * **Design:** pure; the caller escapes it if it lands in Markdown.
 */
export function plainText(items: readonly RichText[]): string {
	return items.map((item) => item.plain_text).join("");
}
