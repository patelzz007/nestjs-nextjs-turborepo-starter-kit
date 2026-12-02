// Every catalogued component's pages can load what they show: its written content and its API reference. The
// loaders are generated (`pnpm showcase:generate`), one lazy import per component; a component whose loader is
// missing, or whose generated module fails to import, would render an empty page.
import { describe, expect, it } from "vitest";

import { SHOWCASE_CATALOG_ORDER } from "@/components/component-showcase/showcase-catalog";
import { loadShowcaseApi, loadShowcaseContent } from "@/components/component-showcase/showcase-docs-data";

const SLUGS: readonly string[] = SHOWCASE_CATALOG_ORDER.map(({ entry }): string => entry.slug);

describe("loadShowcaseContent", () => {
	it.each(SLUGS)("loads %s's overview and docs", async (slug: string): Promise<void> => {
		const content = await loadShowcaseContent(slug);

		expect(content?.overview.body.length).toBeGreaterThan(0);
		expect(content?.docs.body.length).toBeGreaterThan(0);
	});

	it("has nothing for a component the catalog does not know", async () => {
		await expect(loadShowcaseContent("not-a-component")).resolves.toBeNull();
	});
});

describe("loadShowcaseApi", () => {
	it.each(SLUGS)("loads %s's API reference, each entry naming the module it comes from", async (slug: string): Promise<void> => {
		const entries = await loadShowcaseApi(slug);

		for (const entry of entries) {
			expect(entry.module).toMatch(/^@workspace\/ui\//u);
		}
	});

	it("has no entries for a component the catalog does not know", async () => {
		await expect(loadShowcaseApi("not-a-component")).resolves.toEqual([]);
	});
});
