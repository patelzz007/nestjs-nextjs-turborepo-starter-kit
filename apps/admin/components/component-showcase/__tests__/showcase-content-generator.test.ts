import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { parseOverview } from "@workspace/tooling/showcase-core";

import { SHOWCASE_CATALOG_ORDER } from "@/components/component-showcase/showcase-catalog";

import {
	CONTENT_DIR,
	CONTENT_INDEX_FILE,
	contentIndexSource,
	contentModuleSource,
	DOCS_FILE,
	OVERVIEW_FILE,
	parseDocs,
	readComponentContent,
	SHOWCASE_ALIAS,
} from "../../../scripts/showcase-content";
import { EXAMPLES_DIR, readComponentFeatures, type ComponentFeatures, type GeneratedFeature } from "../../../scripts/showcase-features";

import { formattedAll, ROOT } from "./formatted-sources";

/** Generating and formatting every module takes a few seconds. */
const FRESHNESS_TIMEOUT_MS = 60_000;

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

const FEATURE: GeneratedFeature = {
	id: "c-kbd-1",
	label: "Basic",
	description: "One key.",
	file: "kbd-1",
	export: "Kbd1Example",
	anchor: "basic",
	source: "export function Kbd1Example() {}\n",
	part: null,
};

const COMPONENTS: readonly ComponentFeatures[] = readComponentFeatures(ROOT);

describe("showcase content generator", () => {
	it("checks a docs page's API block and its examples, each with its page part", () => {
		const docs = parseDocs("## Usage\n\n```showcase-example\nc-kbd-1\n```\n\n## API Reference\n\n```showcase-api\n```\n", "kbd/docs.md", [FEATURE]);
		expect(docs.examples).toEqual([{ id: "c-kbd-1", label: "Basic", anchor: "basic", part: null, file: "kbd-1", source: FEATURE.source }]);
		expect(() => parseDocs("## Usage\n\nNo API.\n", "kbd/docs.md", [FEATURE])).toThrow("needs exactly one ```showcase-api``` block (found 0)");
		expect(() => parseDocs("## Usage\n\n```showcase-api\n```\n\n```showcase-example\nc-kbd-9\n```\n", "kbd/docs.md", [FEATURE])).toThrow('names "c-kbd-9"');
	});

	it("writes each content module and the index", () => {
		const content = { overview: parseOverview(OVERVIEW, "kbd/overview.md"), docs: parseDocs("## Usage\n\n```showcase-api\n```\n", "kbd/docs.md", [FEATURE]) };
		expect(contentModuleSource("kbd", content, SHOWCASE_ALIAS)).toContain("export const SHOWCASE_COMPONENT_CONTENT: ShowcaseContent = {");
		expect(contentIndexSource(["kbd"], SHOWCASE_ALIAS)).toContain(
			'["kbd", async (): Promise<ShowcaseContent> => (await import("@/components/component-showcase/generated/content/kbd")).SHOWCASE_COMPONENT_CONTENT]',
		);
	});

	it("gives every catalog component its overview and its docs", () => {
		const missing = SHOWCASE_CATALOG_ORDER.flatMap(({ entry }): string[] =>
			[OVERVIEW_FILE, DOCS_FILE]
				.filter((file: string): boolean => !existsSync(path.join(ROOT, EXAMPLES_DIR, entry.slug, file)))
				.map((file: string): string => `${entry.slug}/${file}`),
		);
		expect(missing).toEqual([]);
	});

	it("keeps every generated content module up to date — run `pnpm showcase:generate`", { timeout: FRESHNESS_TIMEOUT_MS }, () => {
		const written = COMPONENTS.flatMap((component: ComponentFeatures): [string, string][] => {
			const content = readComponentContent(ROOT, component);
			return content === null ? [] : [[`${CONTENT_DIR}/${component.slug}.ts`, contentModuleSource(component.slug, content, SHOWCASE_ALIAS)]];
		});
		const slugs = written.map(([file]): string => path.basename(file, ".ts"));
		const expected = new Map<string, string>([[CONTENT_INDEX_FILE, contentIndexSource(slugs, SHOWCASE_ALIAS)], ...written]);
		for (const [file, source] of formattedAll(expected)) {
			expect(readFileSync(path.join(ROOT, file), "utf8"), file).toBe(source);
		}
		// One module per component with content, plus the index.
		expect(readdirSync(path.join(ROOT, CONTENT_DIR)).length).toBe(written.length + 1);
	});
});
