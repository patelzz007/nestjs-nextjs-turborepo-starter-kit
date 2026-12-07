import type { Blockquote, Code, Emphasis, Html, Image, ListItem, Paragraph, PhrasingContent, Root, Table, TableCell, TableRow, Text } from "mdast";
import { CaughtValueSchema, caughtValueError } from "@workspace/shared";
import { PeleError, parse } from "pele";
import { visit } from "unist-util-visit";
import { z } from "zod";

import { escapeHtml } from "./html";

/**
 * Remark (markdown AST) plugins for the docs site. Every plugin is pure AST
 * logic and emits **plain HTML elements** (through mdast `data.hName` /
 * `data.hProperties`, or small `html` nodes) — no framework components — so
 * the same markdown renders identically in any static pipeline and is
 * unit-testable without a browser.
 *
 * - `> [!NOTE]` blockquotes      → `<aside class="callout" data-kind="info">`
 * - glossary terms in prose      → `<abbr title="…">`
 * - relative image URLs          → `/images/…` (served from repo-root `docs/images/`)
 * - image-bearing tables         → a responsive screenshot gallery
 * - `mermaid` fences             → `<figure class="diagram">` (validated here, drawn by Pele client-side)
 * - `[x]` / `[ ]` task markers   → ✓ / ☐ text
 * - the leading H1               → removed (the page title comes from frontmatter)
 */

// ─── Callouts ───────────────────────────────────────────────────────────────

export const QuoteKindSchema = z.enum(["info", "tip", "warning", "error", "success"]);

export type QuoteKind = z.infer<typeof QuoteKindSchema>;

/** Every `[!KIND]` marker the callout pattern accepts, lower-cased. */
export const QuoteMarkerSchema = z.enum(["note", "info", "tip", "success", "warning", "caution", "important", "error", "danger"]);

export type QuoteMarker = z.infer<typeof QuoteMarkerSchema>;

/** GitHub-style `[!KIND]` markers → callout kind. */
export const QUOTE_MARKER_KINDS: Readonly<Record<QuoteMarker, QuoteKind>> = {
	note: "info",
	info: "info",
	tip: "tip",
	success: "success",
	warning: "warning",
	caution: "warning",
	important: "warning",
	error: "error",
	danger: "error",
};

/** Human label rendered as the callout title for an explicit marker. */
const MARKER_TITLES: Readonly<Record<QuoteMarker, string>> = {
	note: "Note",
	info: "Info",
	tip: "Tip",
	success: "Success",
	warning: "Warning",
	caution: "Caution",
	important: "Important",
	error: "Error",
	danger: "Danger",
};

/**
 * Word-boundary anchored keyword detection for plain (marker-less) quotes.
 *
 * **How to use:** `detectQuoteKind(collectText(quote))`.
 * **Where to use:** {@link remarkCallouts}; tests.
 * **Design:** pure; the keyword table is data, so a new kind is a row, not a branch (OCP).
 */
export function detectQuoteKind(text: string): QuoteKind {
	const lower = text.toLowerCase();
	if (/(?:\b(?:errors?|failed?|failure|broken|danger)\b|❌)/.test(lower)) {
		return "error";
	}
	if (/(?:\b(?:warnings?|caution|careful|important|gotcha|never|don'?t|wipes|pending)\b|⚠)/.test(lower)) {
		return "warning";
	}
	if (/(?:\b(?:success|succeeded)\b|✅)/.test(lower)) {
		return "success";
	}
	if (/(?:\b(?:tip|tips)\b|💡)/.test(lower)) {
		return "tip";
	}
	return "info";
}

/** Structural view of an mdast node — only the fields the text helpers read. */
interface MdastNodeLike {
	readonly type: string;
	readonly value?: string;
	readonly children?: readonly MdastNodeLike[];
}

/**
 * Recursively joins all text in an mdast subtree (inline code and raw html included).
 *
 * **How to use:** `node.children.map(collectText).join("")`.
 * **Where to use:** callouts and the gallery's row labels.
 * **Design:** pure recursive reducer.
 */
export function collectText(node: MdastNodeLike): string {
	if ((node.type === "text" || node.type === "inlineCode" || node.type === "html") && node.value !== undefined) {
		return node.value;
	}
	return node.children === undefined ? "" : node.children.map(collectText).join("");
}

const MARKER_PATTERN = /^\[!(?<kind>NOTE|INFO|TIP|SUCCESS|WARNING|CAUTION|IMPORTANT|ERROR|DANGER)\]\s*/i;

/**
 * Removes the `[!KIND]` marker from the quote's first text node (dropping an emptied paragraph).
 *
 * **Design:** a private helper of {@link remarkCallouts}; mutates only the given quote.
 */
function stripMarker(node: Blockquote): void {
	const paragraphIndex = node.children.findIndex((child) => child.type === "paragraph");
	const paragraph = node.children[paragraphIndex];
	const textIndex = paragraph?.type === "paragraph" ? paragraph.children.findIndex((child) => child.type === "text") : -1;
	const text = paragraph?.type === "paragraph" ? paragraph.children[textIndex] : undefined;
	// A marker was read from the first paragraph's text, so a quote that has one has both.
	if (paragraph?.type !== "paragraph" || text?.type !== "text") {
		return;
	}
	const stripped = text.value.replace(MARKER_PATTERN, "").trimStart();
	if (stripped.length > 0) {
		text.value = stripped;
		return;
	}
	if (paragraph.children.length <= 1) {
		node.children.splice(paragraphIndex, 1);
	} else {
		paragraph.children.splice(textIndex, 1);
	}
}

/**
 * Turns blockquotes into callouts: `<aside class="callout" data-kind="…">`,
 * with a `<p class="callout-title">` for explicit `[!KIND]` markers. Plain
 * quotes get a kind from keyword detection and no title.
 *
 * **How to use:** `.use(remarkCallouts)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a unified plugin (Visitor); markers parsed through a Zod enum, not string checks.
 */
export function remarkCallouts(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "blockquote", (node: Blockquote) => {
			const text = node.children.map(collectText).join("");
			const marker = QuoteMarkerSchema.optional().parse(MARKER_PATTERN.exec(text)?.groups?.kind?.toLowerCase());
			const kind: QuoteKind = marker === undefined ? detectQuoteKind(text) : QUOTE_MARKER_KINDS[marker];

			if (marker !== undefined) {
				stripMarker(node);
				const title: Paragraph = {
					type: "paragraph",
					data: { hProperties: { className: ["callout-title"] } },
					children: [{ type: "text", value: MARKER_TITLES[marker] }],
				};
				node.children.unshift(title);
			}

			node.data = { hName: "aside", hProperties: { className: ["callout"], "data-kind": kind } };
		});
	};
}

// ─── Glossary ───────────────────────────────────────────────────────────────

export interface GlossaryEntry {
	readonly term: string;
	readonly definition: string;
}

/** Terms wrapped in `<abbr title>` hover tooltips (longest term wins). */
export const GLOSSARY_TERMS: readonly GlossaryEntry[] = [
	{ term: "RBAC", definition: "Role-based access control — permissions granted via roles" },
	{ term: "ReBAC", definition: "Relationship-based access control — access derived from relationships such as membership" },
	{ term: "ABAC", definition: "Attribute-based access control — conditions on user and resource attributes" },
	{ term: "RLS", definition: "PostgreSQL Row-Level Security — database rules that hide rows per session" },
	{ term: "JWT", definition: "JSON Web Token — a signed, self-contained auth token" },
	{ term: "jti", definition: "JWT ID — a unique per-token identifier used to revoke sessions" },
	{ term: "HS256", definition: "HMAC-SHA256 — the symmetric signing algorithm for these JWTs" },
	{ term: "CORS", definition: "Cross-Origin Resource Sharing — which origins may call the API" },
	{ term: "CSRF", definition: "Cross-Site Request Forgery — an attack mitigated by SameSite cookies" },
	{ term: "SSR", definition: "Server-side rendering — HTML produced on the server per request" },
	{ term: "SPA", definition: "Single-page application — client-side navigation without full reloads" },
	{ term: "DTO", definition: "Data Transfer Object — the typed shape of a request/response body" },
	{ term: "ORM", definition: "Object-relational mapper — Prisma maps tables to TypeScript objects" },
	{ term: "idempotent", definition: "Safe to run repeatedly — the second run leaves the same state" },
];

/** The glossary pattern's two groups, which always take part in a match. */
const GlossaryMatchGroupsSchema = z.object({ prefix: z.string(), term: z.string() });

/**
 * A string matched literally inside a `RegExp` (every metacharacter escaped).
 *
 * **Design:** pure helper, so a glossary term can never inject pattern syntax.
 */
function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The mdast node of one glossary term: an emphasis that renders as `<abbr title>`.
 *
 * **Design:** a small factory, so every term renders the same way.
 */
function glossaryNode(term: string, definition: string): Emphasis {
	return {
		type: "emphasis",
		data: { hName: "abbr", hProperties: { title: definition, className: ["glossary-term"] } },
		children: [{ type: "text", value: term }],
	};
}

/**
 * Splits one text value into text + `<abbr>` pieces for every glossary match (longest term first, whole words only).
 *
 * **How to use:** `splitGlossaryTerms(text.value)`; pass `entries` to test with a custom glossary.
 * **Where to use:** {@link remarkGlossary}; tests.
 * **Design:** pure; the glossary is injectable (DIP) with the docs' terms as the default.
 */
export function splitGlossaryTerms(value: string, entries: readonly GlossaryEntry[] = GLOSSARY_TERMS): readonly PhrasingContent[] {
	const sorted = [...entries].sort((a, b) => b.term.length - a.term.length);
	const alternation = sorted.map((entry) => escapeRegExp(entry.term)).join("|");
	const pattern = new RegExp(`(?<prefix>^|[^A-Za-z0-9])(?<term>${alternation})(?=$|[^A-Za-z0-9])`, "g");
	const definitions = new Map(sorted.map((entry) => [entry.term, entry.definition]));

	const pieces: PhrasingContent[] = [];
	let cursor = 0;
	for (const match of value.matchAll(pattern)) {
		const { prefix, term } = GlossaryMatchGroupsSchema.parse(match.groups);
		const start = match.index + prefix.length;
		if (start > cursor) {
			pieces.push({ type: "text", value: value.slice(cursor, start) } satisfies Text);
		}
		// The pattern is built from the definitions' terms, so each has one; `join` reads it as a string.
		pieces.push(glossaryNode(term, [definitions.get(term)].join("")));
		cursor = start + term.length;
	}
	if (pieces.length === 0) {
		return [{ type: "text", value }];
	}
	if (cursor < value.length) {
		pieces.push({ type: "text", value: value.slice(cursor) });
	}
	return pieces;
}

/**
 * Wraps glossary terms found in paragraph text (never inside code, links, or headings).
 *
 * **How to use:** `.use(remarkGlossary)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a thin unified plugin over the pure splitter.
 */
export function remarkGlossary(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "paragraph", (node: Paragraph) => {
			node.children = node.children.flatMap((child): readonly PhrasingContent[] => (child.type === "text" ? splitGlossaryTerms(child.value) : [child]));
		});
	};
}

// ─── Images ─────────────────────────────────────────────────────────────────

/**
 * `./images/x.png`, `../images/x.png`, `images/x.png` → `/images/x.png`; anything else unchanged.
 *
 * **How to use:** `rewriteImageUrl(image.url)`.
 * **Where to use:** image plugins, the gallery and media fences.
 * **Design:** pure; one rule for every place an image URL appears (DRY).
 */
export function rewriteImageUrl(url: string): string {
	if (url.startsWith("./")) {
		return `/${url.slice(2)}`;
	}
	if (url.startsWith("../")) {
		return `/${url.replace(/^(?:\.\.\/)+/, "")}`;
	}
	if (url.startsWith("images/")) {
		return `/${url}`;
	}
	return url;
}

/**
 * Rewrites repo-relative image URLs to the `/images/…` route (repo-root `docs/images/`).
 *
 * **How to use:** `.use(remarkImageUrls)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a thin unified plugin over {@link rewriteImageUrl}.
 */
export function remarkImageUrls(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "image", (node: Image) => {
			node.url = rewriteImageUrl(node.url);
		});
	};
}

// ─── Image gallery ──────────────────────────────────────────────────────────

export interface GalleryItem {
	readonly title: string;
	readonly description: string;
	readonly src: string;
	readonly alt: string;
}

/**
 * The first image in an mdast subtree (depth-first), or `undefined`.
 *
 * **Design:** pure recursive search; a private helper of the gallery.
 */
function findFirstImage(node: MdastNodeLike | Image): Image | undefined {
	if (node.type === "image" && "url" in node) {
		return node;
	}
	if (!("children" in node)) {
		return undefined;
	}
	for (const child of node.children) {
		const found = findFirstImage(child);
		if (found !== undefined) {
			return found;
		}
	}
	return undefined;
}

/**
 * One gallery card from a table body row, or `null` when the row has no image.
 *
 * **How to use:** `galleryItemFromRow(row)`.
 * **Where to use:** {@link remarkImageGallery}; tests.
 * **Design:** pure; title from the alt text, description from the other cells.
 */
export function galleryItemFromRow(row: TableRow): GalleryItem | null {
	const cells: readonly TableCell[] = row.children;
	const imageCell = cells.find((cell) => findFirstImage(cell) !== undefined);
	const image = imageCell === undefined ? undefined : findFirstImage(imageCell);
	if (imageCell === undefined || image === undefined || image.url.length === 0) {
		return null;
	}
	// The parser always gives an image its (possibly empty) alt; `join` reads it as a string.
	const alt = [image.alt].join("");
	const label = cells
		.filter((cell) => cell !== imageCell)
		.map(collectText)
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
	const title = alt.length > 0 ? alt : label;
	const description = (label.startsWith(title) ? label.slice(title.length) : label)
		.replace(/^[(:,\s]+/, "")
		.replace(/[)]+$/, "")
		.trim();
	return { title, description, src: rewriteImageUrl(image.url), alt };
}

/**
 * Renders gallery items as static, escaped HTML.
 *
 * **How to use:** `galleryHtml(items)`.
 * **Where to use:** {@link remarkImageGallery}; tests.
 * **Design:** security — every value HTML-escaped; pure builder.
 */
export function galleryHtml(items: readonly GalleryItem[]): string {
	const figures = items
		.map(
			(item) =>
				`<figure class="gallery-item"><a href="${escapeHtml(item.src)}" target="_blank" rel="noopener"><img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.alt)}" loading="lazy" decoding="async"></a>` +
				`<figcaption><strong>${escapeHtml(item.title)}</strong>${item.description.length > 0 ? `<span>${escapeHtml(item.description)}</span>` : ""}</figcaption></figure>`,
		)
		.join("");
	return `<div class="image-gallery">${figures}</div>`;
}

/**
 * Tables whose every body row holds an image become a screenshot gallery grid.
 *
 * **How to use:** `.use(remarkImageGallery)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a unified plugin; all-or-nothing per table, so a mixed table stays a table.
 */
export function remarkImageGallery(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "table", (node: Table, index, parent) => {
			const bodyRows = node.children.slice(1);
			if (bodyRows.length === 0 || parent === undefined || index === undefined) {
				return;
			}
			const items: GalleryItem[] = [];
			for (const row of bodyRows) {
				const item = galleryItemFromRow(row);
				if (item === null) {
					return;
				}
				items.push(item);
			}
			const html: Html = { type: "html", value: galleryHtml(items) };
			parent.children.splice(index, 1, html);
		});
	};
}

// ─── Diagrams ───────────────────────────────────────────────────────────────

/**
 * A diagram fence whose Mermaid source Pele cannot parse: the build stops instead of shipping a broken diagram.
 *
 * **How to use:** thrown by {@link remarkDiagrams}; fix the diagram on the line it names.
 * **Where to use:** the docs build.
 * **Design:** a named error that keeps the parser error as its `cause`.
 */
export class DiagramSyntaxError extends Error {
	/**
	 * @param message where the diagram is and what is wrong
	 * @param options the parser's error, kept as `cause`
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** standard `Error` cause chaining.
	 */
	public constructor(message: string, options: { readonly cause: Error }) {
		super(message, options);
		this.name = "DiagramSyntaxError";
	}
}

/**
 * Where in the markdown file a diagram error is, for the build error message.
 *
 * **Design:** a private helper; the file line is the fence line plus Pele's line.
 */
function diagramErrorMessage(node: Code, error: Error): string {
	const fenceLine = node.position?.start.line;
	if (error instanceof PeleError && fenceLine !== undefined) {
		// The fence is line `fenceLine`; Pele counts the source from 1, starting on the next line.
		return `Diagram on line ${String(fenceLine + error.line)} does not parse: ${error.message}`;
	}
	return `Diagram${fenceLine === undefined ? "" : ` at line ${String(fenceLine)}`} does not parse: ${error.message}`;
}

/**
 * `mermaid` fences become `<figure class="diagram"><pre class="diagram-source">`
 * for the client-side Pele renderer (src/scripts/diagrams.ts), never
 * syntax-highlighted. Every diagram is parsed here first, so a syntax error
 * fails the build with its line instead of reaching a reader as a broken figure.
 * The source stays in the page: readers without scripts, and screen readers,
 * still get it.
 *
 * **How to use:** `.use(remarkDiagrams)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** fail fast at build time; the source is escaped (security) and kept for accessibility.
 */
export function remarkDiagrams(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "code", (node: Code, index, parent) => {
			if (node.lang !== "mermaid" || parent === undefined || index === undefined) {
				return;
			}
			try {
				parse(node.value);
			} catch (error) {
				const cause = caughtValueError(CaughtValueSchema.safeParse(error).data);
				throw new DiagramSyntaxError(diagramErrorMessage(node, cause), { cause });
			}
			const html: Html = { type: "html", value: `<figure class="diagram"><pre class="diagram-source">${escapeHtml(node.value)}</pre></figure>` };
			parent.children.splice(index, 1, html);
		});
	};
}

// ─── Task markers ───────────────────────────────────────────────────────────

const TASK_MARKER_PATTERN = /^\[(?<state>x| )\]\s?(?<label>.*)$/s;
const TASK_DONE = "✓";
const TASK_PENDING = "☐";
/** The task pattern's two groups, which always take part in a match. */
const TaskMarkerGroupsSchema = z.object({ state: z.enum(["x", " "]), label: z.string() });

/**
 * `[x] Label` → `✓ Label`, `[ ] Label` → `☐ Label`; `null` when the text has no marker.
 *
 * **How to use:** `replaceTaskMarker(text.value) ?? text.value`.
 * **Where to use:** {@link remarkTaskMarkers}; tests.
 * **Design:** pure; named groups parsed with Zod.
 */
export function replaceTaskMarker(text: string): string | null {
	const match = TASK_MARKER_PATTERN.exec(text);
	if (match === null) {
		return null;
	}
	const { state, label } = TaskMarkerGroupsSchema.parse(match.groups);
	return `${state === "x" ? TASK_DONE : TASK_PENDING} ${label}`;
}

/**
 * Whether a list item's paragraph already starts with a task symbol or a `[x]` marker (so none is added twice).
 *
 * **Design:** pure private predicate.
 */
function startsWithTaskMarker(paragraph: Paragraph): boolean {
	const [first] = paragraph.children;
	return first?.type === "text" && (first.value.startsWith(TASK_DONE) || first.value.startsWith(TASK_PENDING) || TASK_MARKER_PATTERN.test(first.value));
}

/**
 * Renders task markers as static symbols: in table cells (GFM has no task
 * syntax there) and in GFM task lists (clearing `checked`, so no disabled
 * `<input>` checkbox is emitted).
 *
 * **How to use:** `.use(remarkTaskMarkers)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a unified plugin (Visitor) over the pure marker replacer.
 */
export function remarkTaskMarkers(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "tableCell", (cell: TableCell) => {
			const [first] = cell.children;
			if (first?.type !== "text") {
				return;
			}
			const replaced = replaceTaskMarker(first.value);
			if (replaced !== null) {
				first.value = replaced;
			}
		});

		visit(tree, "listItem", (item: ListItem) => {
			const checked = item.checked;
			if (checked === null || checked === undefined) {
				return;
			}
			const marker = checked ? TASK_DONE : TASK_PENDING;
			item.checked = null;
			const [first] = item.children;
			if (first?.type !== "paragraph" || startsWithTaskMarker(first)) {
				return;
			}
			const [lead] = first.children;
			if (lead?.type === "text") {
				lead.value = `${marker} ${lead.value}`;
			} else {
				first.children.unshift({ type: "text", value: `${marker} ` });
			}
		});
	};
}

// ─── Leading heading ────────────────────────────────────────────────────────

/**
 * Removes the first top-level H1 — the page title renders from frontmatter.
 *
 * **How to use:** `.use(remarkStripFirstHeading)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a unified plugin (SRP), so a page never shows its title twice.
 */
export function remarkStripFirstHeading(): (tree: Root) => void {
	return (tree: Root): void => {
		const index = tree.children.findIndex((child) => child.type === "heading" && child.depth === 1);
		if (index >= 0) {
			tree.children.splice(index, 1);
		}
	};
}
