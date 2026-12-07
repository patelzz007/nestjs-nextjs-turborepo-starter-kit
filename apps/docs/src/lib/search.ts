import { z } from "zod";

/**
 * Client-side search over a small JSON index built at `astro build` time
 * (`/search-index.json`, src/routes/search-index[.]json.ts). The site has ~130 pages, so one lazily-fetched
 * index keeps search instant and dependency-free; revisit (e.g. Pagefind) if
 * the corpus grows past a few MB.
 *
 * Each guide contributes one `page` entry (title, section, plain text) and one
 * `heading` entry per h2/h3, so a query can land directly on a section.
 */
export const SearchEntryKindSchema = z.enum(["page", "heading"]);

export const SearchEntrySchema = z
	.object({
		kind: SearchEntryKindSchema,
		title: z.string(),
		href: z.string(),
		/** Sidebar section (pages) or parent page title (headings). */
		context: z.string(),
		text: z.string(),
	})
	.strict();

export type SearchEntry = z.output<typeof SearchEntrySchema>;

export const SearchIndexSchema = z.array(SearchEntrySchema);

export interface SearchHit {
	readonly entry: SearchEntry;
	readonly score: number;
	/** Short plain-text excerpt around the first body match ("" when the title matched). */
	readonly excerpt: string;
}

/** Characters of body text kept per page — enough for relevant matches without a huge index. */
export const MAX_INDEXED_CHARACTERS = 8000;
/** Characters shown on each side of a match in an excerpt. */
const EXCERPT_RADIUS = 60;

const SCORE = {
	titlePrefix: 60,
	titleTerm: 30,
	contextTerm: 8,
	textTerm: 4,
	pageBonus: 3,
} satisfies Readonly<Record<string, number>>;

/**
 * Markdown → searchable plain text (code blocks, markup, links and HTML removed), capped in length.
 *
 * **How to use:** `toPlainText(entry.body)`.
 * **Where to use:** building the search index.
 * **Design:** pure; capped so the index stays small.
 */
export function toPlainText(markdown: string): string {
	return markdown
		.replace(/```[\s\S]*?```/g, " ")
		.replace(/<[^>]+>/g, " ")
		.replace(/!\[([^\]]*)]\([^)]*\)/g, "$1")
		.replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
		.replace(/^\s{0,3}(?:#{1,6}|>+|[-*+]|\d+\.)\s+/gm, "")
		.replace(/^\s*\|?\s*:?-{3,}.*$/gm, " ")
		.replace(/[`*_~|]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MAX_INDEXED_CHARACTERS);
}

/**
 * Lower-cased, de-duplicated query terms.
 *
 * **How to use:** `queryTerms(input.value)`.
 * **Where to use:** {@link searchIndex}; result highlighting.
 * **Design:** pure.
 */
export function queryTerms(query: string): readonly string[] {
	return [
		...new Set(
			query
				.toLowerCase()
				.split(/\s+/)
				.filter((term) => term.length > 0),
		),
	];
}

/**
 * A short excerpt of `text` around the first `term`. Only called for a term `scoreEntry` already found in the
 * lower-cased text, so the index is never -1.
 *
 * **Design:** pure helper.
 */
function excerptAround(text: string, term: string): string {
	const index = text.toLowerCase().indexOf(term);
	const start = Math.max(0, index - EXCERPT_RADIUS);
	const end = Math.min(text.length, index + term.length + EXCERPT_RADIUS);
	return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/**
 * An entry's score when it contains every term (title beats section beats text; pages and title prefixes get a
 * bonus), or `null` when any term is missing.
 *
 * **Design:** pure; weights are named data.
 */
function scoreEntry(entry: SearchEntry, terms: readonly string[], phrase: string): SearchHit | null {
	const title = entry.title.toLowerCase();
	const context = entry.context.toLowerCase();
	const text = entry.text.toLowerCase();
	let score = entry.kind === "page" ? SCORE.pageBonus : 0;
	let firstTextOnlyTerm: string | null = null;

	for (const term of terms) {
		if (title.includes(term)) {
			score += SCORE.titleTerm;
		} else if (context.includes(term)) {
			score += SCORE.contextTerm;
		} else if (text.includes(term)) {
			score += SCORE.textTerm;
			firstTextOnlyTerm ??= term;
		} else {
			return null;
		}
	}
	if (title.startsWith(phrase)) {
		score += SCORE.titlePrefix;
	}
	return { entry, score, excerpt: firstTextOnlyTerm === null ? "" : excerptAround(entry.text, firstTextOnlyTerm) };
}

/**
 * Entries matching every query term, best first (ties by title).
 *
 * **How to use:** `searchIndex(index, query, 20)`.
 * **Where to use:** the search dialog and page.
 * **Design:** pure, in-memory; no search service needed for a docs site.
 */
export function searchIndex(index: readonly SearchEntry[], query: string, limit: number): readonly SearchHit[] {
	const terms = queryTerms(query);
	if (terms.length === 0) {
		return [];
	}
	const phrase = terms.join(" ");
	return index
		.map((entry) => scoreEntry(entry, terms, phrase))
		.filter((hit): hit is SearchHit => hit !== null)
		.sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
		.slice(0, limit);
}
