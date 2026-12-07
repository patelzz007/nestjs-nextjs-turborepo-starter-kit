// The showcase's written content format, shared by the web (apps/admin) and the
// mobile (apps/mobile) showcase generators:
//
// - examples/<component>/overview.md — the component page's prose. Its `##`
//   sections "When to use", "When not to use" and "Notes" are bullet lists;
//   "Frequently asked questions" holds one `###` per question; every other
//   section is the overview, kept as Markdown.
// - examples/<component>/docs.md — the docs page, in Markdown, with exactly one
//   API fenced block (where the generated API reference goes) and any number of
//   example fenced blocks naming an example by its id.
//
// **Design:** Single Responsibility — this module parses and checks the format
// and nothing else: it reads no files and writes no generated module, so each
// app keeps its own file layout and output. Open/Closed — `parseDocs` is generic
// over the app's feature and example shapes, so an app adds fields (the web's
// page `part`) without this module changing.

const WHEN_TO_USE = "When to use";
const WHEN_NOT_TO_USE = "When not to use";
const NOTES = "Notes";
const FAQ = "Frequently asked questions";
const LIST_SECTIONS = new Set([WHEN_TO_USE, WHEN_NOT_TO_USE, NOTES]);
const FENCE = /^(?<marks>```+|~~~+)(?<info>.*)$/u;
const HEADING = /^(?<level>#{2,3}) +(?<title>.+?)\s*$/u;
const LIST_ITEM = /^- +(?<item>.+)$/u;
const CONTINUATION = /^ {2,}(?<text>\S.*)$/u;

/** A `##` section of a Markdown file: its title and its lines (code fences kept whole). */
export interface MarkdownSection {
	readonly title: string;
	readonly lines: readonly string[];
}

/** One question of a component's FAQ, its answer in Markdown. */
export interface ShowcaseFaqEntry {
	readonly question: string;
	readonly answer: string;
}

/** The component page's prose: when to reach for it, an overview, and its FAQ. Every list item is inline Markdown. */
export interface ShowcaseOverview {
	readonly whenToUse: readonly string[];
	readonly whenNotToUse: readonly string[];
	readonly notes: readonly string[];
	/** The overview sections (`##` and `###`), in Markdown. */
	readonly body: string;
	readonly faq: readonly ShowcaseFaqEntry[];
}

/** The fenced-block languages of a docs page: the API reference's, and one example's (its body is the example's id). */
export interface ShowcaseFences {
	readonly api: string;
	readonly example: string;
}

/** A docs page: its Markdown and every example its body shows, in the app's own example shape. */
export interface ParsedDocs<TExample> {
	readonly body: string;
	readonly examples: readonly TExample[];
}

/**
 * `markdown` split at its `##` headings (a `##` inside a code fence is code). Text before the first heading is an error.
 *
 * **Design:** a pure function (Single Responsibility: sectioning only); the
 * section rules live in `parseOverview`.
 *
 * **How to use:** `sectionsOf(text, "button/overview.md")`; the file name only
 * labels the error.
 *
 * **Where to use:** before reading a section of an overview or docs page.
 */
export function sectionsOf(markdown: string, file: string): MarkdownSection[] {
	const sections: { title: string; lines: string[] }[] = [];
	let fence: string | null = null;
	for (const line of markdown.replace(/\r\n/gu, "\n").split("\n")) {
		const fenceMarks = FENCE.exec(line)?.groups?.marks;
		if (fenceMarks !== undefined) {
			fence = fence === null ? fenceMarks : fenceMarks.startsWith(fence) ? null : fence;
		}
		const heading = fence === null ? HEADING.exec(line)?.groups : undefined;
		if (heading?.level === "##") {
			// The heading pattern requires its title.
			sections.push({ title: [heading.title].join(""), lines: [] });
			continue;
		}
		const current = sections.at(-1);
		if (current === undefined) {
			if (line.trim() !== "") {
				throw new Error(`${file}: text before the first "## " heading`);
			}
			continue;
		}
		current.lines.push(line);
	}
	return sections.map(({ title, lines }): MarkdownSection => ({ title, lines }));
}

/**
 * The bullet items of a list section (a continuation line, indented, joins its item).
 *
 * **Design:** a pure function that rejects anything but a list, so a section
 * the page renders as bullets can never hold stray prose.
 *
 * **How to use:** `listItemsOf(section, file)` on a "When to use" section.
 *
 * **Where to use:** the overview's list sections (`parseOverview`).
 */
export function listItemsOf(section: MarkdownSection, file: string): string[] {
	const items: string[] = [];
	for (const line of section.lines) {
		const item = LIST_ITEM.exec(line)?.groups?.item;
		const continuation = CONTINUATION.exec(line)?.groups?.text;
		if (item !== undefined) {
			items.push(item.trim());
		} else if (continuation !== undefined && items.length > 0) {
			// There is an item to continue (checked just above).
			items.push(`${[items.pop()].join("")} ${continuation.trim()}`);
		} else if (line.trim() !== "") {
			throw new Error(`${file}: "## ${section.title}" holds only "- " list items, found: ${line}`);
		}
	}
	if (items.length === 0) {
		throw new Error(`${file}: "## ${section.title}" is empty`);
	}
	return items;
}

/**
 * The FAQ: one `###` question per entry, its answer the Markdown below it.
 *
 * **Design:** a pure function; every question must carry an answer.
 *
 * **How to use:** `faqOf(section, file)` on the "Frequently asked questions" section.
 *
 * **Where to use:** `parseOverview`.
 */
export function faqOf(section: MarkdownSection, file: string): ShowcaseFaqEntry[] {
	const entries: { question: string; lines: string[] }[] = [];
	for (const line of section.lines) {
		const heading = HEADING.exec(line)?.groups;
		if (heading?.level === "###") {
			entries.push({ question: [heading.title].join(""), lines: [] });
		} else if (entries.length > 0) {
			entries.at(-1)?.lines.push(line);
		} else if (line.trim() !== "") {
			throw new Error(`${file}: "## ${FAQ}" must start with a "### " question`);
		}
	}
	const faq = entries.map(({ question, lines }): ShowcaseFaqEntry => ({ question, answer: lines.join("\n").trim() }));
	const unanswered = faq.find(({ answer }): boolean => answer === "");
	if (faq.length === 0 || unanswered !== undefined) {
		throw new Error(`${file}: every FAQ question needs an answer${unanswered === undefined ? "" : ` ("${unanswered.question}")`}`);
	}
	return faq;
}

/**
 * A component page's prose, from its overview.md.
 *
 * **Design:** composes `sectionsOf`, `listItemsOf` and `faqOf` (each one rule),
 * and fails on a missing required section, so a page is never half written.
 *
 * **How to use:** `parseOverview(readFileSync(file, "utf8"), label)`.
 *
 * **Where to use:** each app's content generator, once per component folder.
 */
export function parseOverview(markdown: string, file: string): ShowcaseOverview {
	const sections = sectionsOf(markdown, file);
	const byTitle = new Map(sections.map((section: MarkdownSection): [string, MarkdownSection] => [section.title, section]));
	const required = (title: string): MarkdownSection => {
		const section = byTitle.get(title);
		if (section === undefined) {
			throw new Error(`${file}: missing "## ${title}"`);
		}
		return section;
	};
	const notes = byTitle.get(NOTES);
	const whenToUse = listItemsOf(required(WHEN_TO_USE), file);
	const whenNotToUse = listItemsOf(required(WHEN_NOT_TO_USE), file);
	const faq = faqOf(required(FAQ), file);
	const body = sections
		.filter(({ title }: MarkdownSection): boolean => !LIST_SECTIONS.has(title) && title !== FAQ)
		.map(({ title, lines }: MarkdownSection): string => `## ${title}\n${lines.join("\n")}`.trim())
		.join("\n\n");
	if (body === "") {
		throw new Error(`${file}: needs at least one overview section besides the lists and the FAQ`);
	}
	return { whenToUse, whenNotToUse, notes: notes === undefined ? [] : listItemsOf(notes, file), body, faq };
}

/**
 * The bodies of every ```<language>``` block in `markdown`.
 *
 * **Design:** a pure function; a fence closes only on the same or a longer run
 * of marks with no info string, as CommonMark does.
 *
 * **How to use:** `fencedBlocksOf(docs, "showcase-example")` returns each block's text.
 *
 * **Where to use:** finding a docs page's API and example blocks (`parseDocs`).
 */
export function fencedBlocksOf(markdown: string, language: string): string[] {
	const blocks: string[] = [];
	let open: { marks: string; lines: string[] } | null = null;
	let current: string | null = null;
	for (const line of markdown.split("\n")) {
		const match = FENCE.exec(line)?.groups;
		if (open === null && match !== undefined) {
			// The fence pattern always captures its marks and its (possibly empty) info string.
			open = { marks: [match.marks].join(""), lines: [] };
			current = [match.info].join("").trim();
		} else if (open !== null && match !== undefined && [match.marks].join("").startsWith(open.marks) && [match.info].join("").trim() === "") {
			if (current === language) {
				blocks.push(open.lines.join("\n").trim());
			}
			open = null;
			current = null;
		} else if (open !== null) {
			open.lines.push(line);
		}
	}
	return blocks;
}

/**
 * A docs page, from its docs.md: checked for its one API block and for examples that exist.
 *
 * **Design:** Open/Closed and Dependency Inversion — generic over the app's
 * feature (`TFeature`, anything with an `id`) and example (`TExample`) shapes;
 * the app supplies `toExample`, so the web can add its page `part` while the
 * mobile app does not, without this function changing.
 *
 * **How to use:** `parseDocs(text, label, features, fences, (feature) => ({ id: feature.id, … }))`.
 *
 * **Where to use:** each app's content generator, once per component with a docs.md.
 */
export function parseDocs<TFeature extends { readonly id: string }, TExample>(
	markdown: string,
	file: string,
	features: readonly TFeature[],
	fences: ShowcaseFences,
	toExample: (feature: TFeature) => TExample,
): ParsedDocs<TExample> {
	sectionsOf(markdown, file);
	const apiBlocks = fencedBlocksOf(markdown, fences.api);
	if (apiBlocks.length !== 1) {
		throw new Error(`${file}: needs exactly one \`\`\`${fences.api}\`\`\` block (found ${String(apiBlocks.length)})`);
	}
	const byId = new Map(features.map((feature: TFeature): [string, TFeature] => [feature.id, feature]));
	const examples = [...new Set(fencedBlocksOf(markdown, fences.example))].map((id: string): TExample => {
		const feature = byId.get(id);
		if (feature === undefined) {
			throw new Error(`${file}: \`\`\`${fences.example}\`\`\` names "${id}", which is not one of this component's features`);
		}
		return toExample(feature);
	});
	return { body: markdown.trim(), examples };
}
