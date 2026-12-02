// The server functions' loaders over a small content store (the real one renders the whole repository): each loads
// its data, and a guide or post also leaves its rendered body for the page being rendered.
import { describe, expect, it, vi } from "vitest";

import { readArticleBody } from "../../lib/article-body";
import { createContentStore, type ContentStore } from "../../lib/content";
import type { MarkdownRenderer } from "@workspace/docs-renderer/pipeline";
import { loadGuide, loadLearningCenter, loadNav, loadPost, loadPosts } from "../functions";

const FRONT_MATTER = '---\ntitle: "Plain"\ndescription: "About it"\nauthor: "A"\ncategory: "Engineering"\ndate: 1\nlastUpdated: 1\neditedAt: 1\n---\n';

const render: MarkdownRenderer = (markdown: string) => Promise.resolve({ html: `<p>${String(markdown.length)}</p>`, headings: [] });

const store: ContentStore = createContentStore({
	docs: { "plain.md": `${FRONT_MATTER}Body.` },
	blog: { "note.md": `${FRONT_MATTER}A note.` },
	docsMeta: { pages: ["--- Engineering ---", "plain"] },
	blogMeta: { pages: [] },
	render,
	repoRoot: "/repo",
});

vi.mock("../content.server", () => ({ contentStore: (): Promise<ContentStore> => Promise.resolve(store) }));

describe("server function loaders", () => {
	it("load the sidebar, the learning center and the posts", async () => {
		expect((await loadNav()).length).toBe(1);
		expect((await loadLearningCenter()).sections.length).toBe(1);
		expect((await loadPosts()).map((post) => post.id)).toEqual(["note"]);
	});

	it("load a guide and a post, remembering each body for the page", async () => {
		const guide = await loadGuide({ data: { id: "plain" } });
		expect(readArticleBody(guide.sourcePath)).toMatch(/^<p>\d+<\/p>$/u);
		const post = await loadPost({ data: { id: "note" } });
		expect(readArticleBody(post.sourcePath)).toMatch(/^<p>\d+<\/p>$/u);
	});
});
