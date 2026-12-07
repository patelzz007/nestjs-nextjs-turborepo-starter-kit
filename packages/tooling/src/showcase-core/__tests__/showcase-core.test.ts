import { describe, expect, it } from "vitest";

import {
	clipType,
	cvaDefaultsOf,
	defaultFitsType,
	faqOf,
	fencedBlocksOf,
	listItemsOf,
	orderEntries,
	parseDocs,
	parseOverview,
	pascalCaseOf,
	propsFallbacksOf,
	sectionsOf,
	uniqueAnchors,
	uniqueByName,
	type ApiEntry,
	type ShowcaseFences,
} from "../index.ts";

/** The longest type text the reference shows before cutting it. */
const MAX_TYPE_LENGTH = 240;

const FENCES: ShowcaseFences = { api: "showcase-api", example: "showcase-example" };

const OVERVIEW = `## When to use

- Showing a **key**
- A shortcut in a menu,
  spread over two lines

## When not to use

- A button: use \`Button\`

## Notes

- Pair it with a tooltip

## Keyboard keys

The kit's key cap.

\`\`\`tsx
## not a heading, it is code
\`\`\`

## Frequently asked questions

### Can it show a chord?

Yes, group several keys.
`;

/** A lowercase, hyphen-joined anchor. */
const anchorOf = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/gu, "-");

function entry(name: string, kind: ApiEntry["kind"]): ApiEntry {
	return { name, kind, module: "kit/x", description: "", props: [], inherits: [], signature: null };
}

describe("showcase-core naming", () => {
	it("turns a slug into its TypeScript name", () => {
		expect(pascalCaseOf("data-grid")).toBe("DataGrid");
	});

	it("makes anchors unique within one component", () => {
		expect(uniqueAnchors(["Basic", "Basic", "Sizes", "basic"], anchorOf)).toStrictEqual(["basic", "basic-2", "sizes", "basic-3"]);
	});
});

describe("showcase-core markdown", () => {
	it("splits Markdown at its ## headings, never inside a code fence, and refuses text before the first one", () => {
		expect(sectionsOf(OVERVIEW.replace(/\n/gu, "\r\n"), "x.md").map(({ title }) => title)).toStrictEqual([
			"When to use",
			"When not to use",
			"Notes",
			"Keyboard keys",
			"Frequently asked questions",
		]);
		expect(() => sectionsOf("stray\n## A\n", "x.md")).toThrow('x.md: text before the first "## " heading');
	});

	it("reads list sections, joining continuation lines, and refuses anything else in them", () => {
		expect(listItemsOf({ title: "When to use", lines: ["- one", "  more", "- two"] }, "x.md")).toStrictEqual(["one more", "two"]);
		expect(() => listItemsOf({ title: "Notes", lines: ["prose"] }, "x.md")).toThrow('"## Notes" holds only "- " list items');
		expect(() => listItemsOf({ title: "Notes", lines: [""] }, "x.md")).toThrow('"## Notes" is empty');
	});

	it("reads the FAQ as questions with answers", () => {
		expect(faqOf({ title: "Frequently asked questions", lines: ["### Why?", "", "Because.", "", "### How?", "Like so."] }, "x.md")).toStrictEqual([
			{ question: "Why?", answer: "Because." },
			{ question: "How?", answer: "Like so." },
		]);
		expect(() => faqOf({ title: "Frequently asked questions", lines: ["intro"] }, "x.md")).toThrow('must start with a "### " question');
		expect(() => faqOf({ title: "Frequently asked questions", lines: ["### Why?"] }, "x.md")).toThrow('every FAQ question needs an answer ("Why?")');
		expect(() => faqOf({ title: "Frequently asked questions", lines: [] }, "x.md")).toThrow(/needs an answer$/u);
	});

	it("parses an overview into its lists, its body and its FAQ", () => {
		const overview = parseOverview(OVERVIEW, "kbd/overview.md");
		expect(overview.whenToUse).toStrictEqual(["Showing a **key**", "A shortcut in a menu, spread over two lines"]);
		expect(overview.whenNotToUse).toStrictEqual(["A button: use `Button`"]);
		expect(overview.notes).toStrictEqual(["Pair it with a tooltip"]);
		expect(overview.body).toContain("## Keyboard keys");
		expect(overview.body).toContain("## not a heading, it is code");
		expect(overview.body).not.toContain("When to use");
		expect(overview.faq).toStrictEqual([{ question: "Can it show a chord?", answer: "Yes, group several keys." }]);
	});

	it("names the missing piece of an incomplete overview", () => {
		expect(() => parseOverview("## When to use\n\n- a\n", "kbd/overview.md")).toThrow('kbd/overview.md: missing "## When not to use"');
		expect(() => parseOverview("## When to use\n\n- a\n\n## When not to use\n\n- b\n\n## Frequently asked questions\n\n### Q\n\nA\n", "kbd/overview.md")).toThrow(
			"needs at least one overview section",
		);
		expect(parseOverview(OVERVIEW.replace("## Notes\n\n- Pair it with a tooltip\n\n", ""), "kbd/overview.md").notes).toStrictEqual([]);
	});

	it("finds the fenced blocks of one language, closing a fence only on its own marks", () => {
		const markdown = "```showcase-example\nc-kbd-1\n```\n\n```tsx\nconst a = 1;\n```\n\n````showcase-example\nc-kbd-2\n```\n````\n";
		expect(fencedBlocksOf(markdown, "showcase-example")).toStrictEqual(["c-kbd-1", "c-kbd-2\n```"]);
		expect(fencedBlocksOf(markdown, "tsx")).toStrictEqual(["const a = 1;"]);
	});

	it("checks a docs page's API block and builds each example in the app's own shape", () => {
		const features = [{ id: "c-kbd-1", label: "Basic" }];
		const docs = parseDocs(
			"## Usage\n\n```showcase-example\nc-kbd-1\n```\n\n```showcase-example\nc-kbd-1\n```\n\n```showcase-api\n```\n",
			"kbd/docs.md",
			features,
			FENCES,
			(feature) => ({
				id: feature.id,
				title: feature.label,
			}),
		);
		expect(docs.examples).toStrictEqual([{ id: "c-kbd-1", title: "Basic" }]);
		expect(docs.body.startsWith("## Usage")).toBe(true);
		expect(() => parseDocs("## Usage\n\nNo API.\n", "kbd/docs.md", features, FENCES, (feature) => feature)).toThrow("needs exactly one ```showcase-api``` block (found 0)");
		expect(() => parseDocs("## Usage\n\n```showcase-api\n```\n\n```showcase-example\nc-kbd-9\n```\n", "kbd/docs.md", features, FENCES, (feature) => feature)).toThrow(
			'names "c-kbd-9"',
		);
	});
});

describe("showcase-core API helpers", () => {
	it("reads cva default variants, leaving out a key two calls disagree on", () => {
		const source =
			'const a = cva("", { variants: {}, defaultVariants: { variant: "default", size: "sm" } });\nconst b = cva("", { defaultVariants: { size: "lg", tone: true } });\nconst c = cva("");';
		expect(Object.fromEntries(cvaDefaultsOf(source))).toStrictEqual({ variant: '"default"', tone: "true" });
	});

	it("reads props fallbacks to a literal or a constant, never to a call, leaving out a prop two fallbacks disagree on", () => {
		const source = [
			"const open = props.open ?? false;",
			'const size = props.size ?? "sm";',
			"const hour = props.hour ?? CONFIG.hour;",
			"const count = props.count ?? -2;",
			"const views = props.views ?? DEFAULT_VIEWS;",
			"const now = props.now ?? clock();",
			"const tone = props.tone ?? 1; const again = props.tone ?? 2;",
			"const other = options.label ?? 'x';",
			"const invalid = props.invalid ?? field?.invalid ?? false;",
		].join("\n");
		expect(Object.fromEntries(propsFallbacksOf(source))).toStrictEqual({ open: "false", size: '"sm"', hour: "CONFIG.hour", count: "-2", views: "DEFAULT_VIEWS" });
	});

	it("keeps a default only when the prop's type accepts it", () => {
		expect(defaultFitsType("boolean", "false")).toBe(true);
		expect(defaultFitsType('"a" | true', "true")).toBe(true);
		expect(defaultFitsType("string", "false")).toBe(false);
		expect(defaultFitsType("string | null", "null")).toBe(true);
		expect(defaultFitsType("string", "null")).toBe(false);
		expect(defaultFitsType('"sm" | "md" | null', '"md"')).toBe(true);
		expect(defaultFitsType("string", '"md"')).toBe(true);
		expect(defaultFitsType('"sm" | "lg"', '"md"')).toBe(false);
		expect(defaultFitsType("number", "30")).toBe(true);
		expect(defaultFitsType("7 | 14", "14")).toBe(true);
		expect(defaultFitsType("string", "30")).toBe(false);
		expect(defaultFitsType("readonly number[]", "DEFAULT_WEEKEND_DAYS")).toBe(true);
		expect(defaultFitsType("ChartSize", '"md"')).toBe(true);
		expect(defaultFitsType("TimePickerHourCycle | null", "24")).toBe(true);
	});

	it("flattens a type and cuts a long one", () => {
		expect(clipType("{\n  a: string;\n}")).toBe("{ a: string; }");
		const long = clipType(`"${"x".repeat(MAX_TYPE_LENGTH * 2)}"`);
		expect(long).toHaveLength(MAX_TYPE_LENGTH);
		expect(long.endsWith("…")).toBe(true);
	});

	it("orders the page's own component first, then components, hooks and helpers", () => {
		const ordered = orderEntries("CodeBlock", [
			entry("ansiToLines", "function"),
			entry("useCodeBlockConfig", "hook"),
			entry("CodeBlockHeader", "component"),
			entry("CodeBlock", "component"),
		]);
		expect(ordered.map(({ name }) => name)).toStrictEqual(["CodeBlock", "CodeBlockHeader", "useCodeBlockConfig", "ansiToLines"]);
	});

	it("keeps each name once, at its first occurrence", () => {
		const first = entry("Button", "component");
		expect(uniqueByName([first, entry("useButton", "hook"), { ...first, module: "kit/y" }])).toStrictEqual([first, entry("useButton", "hook")]);
	});
});
