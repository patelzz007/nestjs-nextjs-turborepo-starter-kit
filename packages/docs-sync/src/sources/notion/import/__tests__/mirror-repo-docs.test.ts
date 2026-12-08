import { isStringPrimitive } from "@workspace/shared";
import { beforeAll, describe, expect, it } from "vitest";

import { text } from "../../__tests__/notion-fixtures.ts";
import { NotionClient } from "../../notion-client.ts";
import { NotionPageSchema, type NotionPage } from "../../notion-schemas.ts";
import { readRepoPages, type ImportRepository, type RepoPage } from "../import-repo-docs.ts";
import type { NotionBlockInput } from "../markdown-to-notion.ts";
import {
	EMPTY_MIRROR_MANIFEST,
	mirrorRepoDocs,
	notionIndexOf,
	planPage,
	sortedManifest,
	type MirrorManifest,
	type MirrorOptions,
	type NotionIndex,
	type PulledPage,
} from "../mirror-repo-docs.ts";
import { NotionWriter, type PageProperties } from "../notion-writer.ts";

const SEEN = "2026-11-07T10:00:00.000Z";
const SEEN_MS = Date.parse(SEEN);
const LATER = "2026-11-07T10:01:00.000Z";
const WRITTEN_MS = Date.parse("2026-12-08T00:00:00.000Z");

const GUIDES = "99999999-8888-7777-6666-555555555555";
const SETUP = "11111111-2222-3333-4444-555555555555";
const UNCHANGED = "22222222-2222-3333-4444-555555555555";
const REFUSED = "33333333-2222-3333-4444-555555555555";
const GONE = "44444444-2222-3333-4444-555555555555";
const GONE_EDITED = "55555555-2222-3333-4444-555555555555";
const NO_SLUG = "66666666-2222-3333-4444-555555555555";
const OLD_POST = "77777777-2222-3333-4444-555555555555";
const UNTITLED_POST = "88888888-2222-3333-4444-555555555555";

/** A Notion row: a docs page or folder (with Kind and Parent) or a blog post (without). */
function row(id: string, slug: string | null, options: { readonly kind?: "Page" | "Folder" | null; readonly parent?: string; readonly edited?: string } = {}): NotionPage {
	const { kind = "Page", parent, edited = SEEN } = options;
	return NotionPageSchema.parse({
		object: "page",
		id,
		url: `https://www.notion.so/${id.replaceAll("-", "")}`,
		last_edited_time: edited,
		cover: null,
		properties: {
			Title: { type: "title", title: [text(slug ?? "")] },
			Slug: { type: "rich_text", rich_text: slug === null ? [] : [text(slug)] },
			...(kind === null
				? {}
				: {
						Kind: { type: "select", select: { name: kind } },
						Parent: { type: "relation", relation: parent === undefined ? [] : [{ id: parent }] },
					}),
		},
	});
}

const DOCS_ROWS: readonly NotionPage[] = [
	row(GUIDES, "guides", { kind: "Folder" }),
	row(SETUP, "setup", { parent: GUIDES }),
	row(UNCHANGED, "unchanged"),
	row(REFUSED, "refused"),
	row(GONE, "gone"),
	row(GONE_EDITED, "gone-edited", { edited: LATER }),
	row(NO_SLUG, null),
];
const BLOG_ROWS: readonly NotionPage[] = [row(OLD_POST, "old-post", { kind: null }), row(UNTITLED_POST, null, { kind: null })];

const FILES: Readonly<Record<string, string>> = {
	"docs/meta.json": JSON.stringify({ pages: ["--- Guides ---", "guides/setup", "new/deep/page"] }),
	"docs/guides/setup.md": `---\ntitle: "Setup"\ncoverImage: "/images/covers/setup.png"\n---\n\nHow to set up.\n`,
	"docs/new/deep/page.md": `---\ntitle: "Deep"\n---\n\nSee [setup](../../guides/setup.md).\n`,
	"docs/top.md": `---\ntitle: "Top"\n---\n\nAt the top.\n`,
	"docs/blog/post.md": `---\ntitle: "Post"\n---\n\nHello.\n`,
	"docs/unchanged.md": `---\ntitle: "Unchanged"\n---\n\nSame as last time.\n`,
	"docs/refused.md": `---\ntitle: "Refused"\n---\n\nNever mirrored.\n`,
	"docs/broken.md": "no front matter",
};

function repository(files: Readonly<Record<string, string>> = FILES): ImportRepository {
	return {
		listMarkdown: () => Promise.resolve(Object.keys(files).filter((file) => file.endsWith(".md"))),
		read: (file) => Promise.resolve(files[file] ?? ""),
		readBytes: () => Promise.resolve(new Uint8Array([1, 2, 3])),
	};
}

/** A client that is never reached: the fake writer answers every call itself. */
function idleClient(): NotionClient {
	return new NotionClient("token", {
		fetch: (): Promise<Response> => Promise.reject(new Error("no network in this test")),
		sleep: (): Promise<void> => Promise.resolve(),
		now: (): number => 0,
		random: (): number => 0,
	});
}

/** A writer that answers from fixed rows and records what the mirror asks of it. */
class RecordingWriter extends NotionWriter {
	public readonly calls: string[] = [];
	public readonly bodies = new Map<string, readonly NotionBlockInput[]>();
	private _nextId = 0;

	public constructor() {
		super(idleClient());
	}

	public override listPages(dataSourceId: string): Promise<readonly NotionPage[]> {
		return Promise.resolve(dataSourceId === "docs-ds" ? DOCS_ROWS : BLOG_ROWS);
	}

	public override createPage(dataSourceId: string, page: PageProperties): Promise<string> {
		this._nextId += 1;
		const id = `new-${String(this._nextId)}`;
		this.calls.push(`create ${dataSourceId} ${page.slug} parent=${String(page.tree?.parentId ?? null)} -> ${id}`);
		return Promise.resolve(id);
	}

	public override updatePage(pageId: string, page: PageProperties, cover: object | null): Promise<void> {
		this.calls.push(`update ${pageId} ${page.slug} cover=${String(cover !== null)}`);
		return Promise.resolve();
	}

	public override replaceBody(pageId: string, blocks: readonly NotionBlockInput[]): Promise<void> {
		this.calls.push(`body ${pageId}`);
		this.bodies.set(pageId, blocks);
		return Promise.resolve();
	}

	public override trashPage(pageId: string): Promise<void> {
		this.calls.push(`trash ${pageId}`);
		return Promise.resolve();
	}

	public override editedAt(): Promise<number> {
		return Promise.resolve(WRITTEN_MS);
	}

	public override uploadImage(name: string): Promise<string> {
		this.calls.push(`upload ${name}`);
		return Promise.resolve("upload-1");
	}
}

const TARGETS = { docs: "docs-ds", blog: "blog-ds" };

describe("mirrorRepoDocs", () => {
	let unchangedHash: string;
	let manifest: MirrorManifest;
	const pulled: ReadonlyMap<string, PulledPage> = new Map([["docs/guides/setup.md", { pageId: SETUP.replaceAll("-", "").toUpperCase(), editedAt: SEEN_MS }]]);

	beforeAll(async () => {
		const { pages } = await readRepoPages(repository(), []);
		unchangedHash = pages.find((page) => page.file === "docs/unchanged.md")?.contentHash ?? "";
		manifest = {
			version: 1,
			pages: {
				"docs/unchanged.md": { pageId: UNCHANGED, contentHash: unchangedHash, notionEditedAt: SEEN_MS },
				"docs/broken.md": { pageId: NO_SLUG, contentHash: "old", notionEditedAt: SEEN_MS },
				"docs/gone.md": { pageId: GONE, contentHash: "old", notionEditedAt: SEEN_MS },
				"docs/gone-edited.md": { pageId: GONE_EDITED, contentHash: "old", notionEditedAt: SEEN_MS },
				"docs/gone-already.md": { pageId: "00000000-0000-0000-0000-000000000000", contentHash: "old", notionEditedAt: SEEN_MS },
			},
		};
	});

	function options(overrides: Partial<MirrorOptions> = {}): MirrorOptions & { readonly saved: MirrorManifest[]; readonly lines: string[] } {
		const saved: MirrorManifest[] = [];
		const lines: string[] = [];
		return {
			dryRun: false,
			force: false,
			pulled,
			saveManifest: (next: MirrorManifest): Promise<void> => {
				saved.push(structuredClone(next));
				return Promise.resolve();
			},
			say: (line: string): void => {
				lines.push(line);
			},
			saved,
			lines,
			...overrides,
		};
	}

	it("creates missing folders and pages, updates changed ones, keeps unchanged ones, trashes removed ones, and refuses unseen Notion edits", async () => {
		const writer = new RecordingWriter();
		const run = options();

		const outcome = await mirrorRepoDocs(writer, repository(), TARGETS, manifest, run);

		expect(outcome.steps.map((planned) => `${planned.file} ${planned.action}`)).toStrictEqual([
			"docs/guides/setup.md update",
			"docs/new/deep/page.md create",
			"docs/top.md create",
			"docs/blog/post.md create",
			"docs/unchanged.md unchanged",
			"docs/refused.md refuse",
			"docs/gone.md trash",
			"docs/gone-edited.md refuse",
			"docs/gone-already.md trash",
		]);
		expect(outcome.skipped).toStrictEqual(["docs/broken.md"]);
		expect(writer.calls).toStrictEqual([
			"create docs-ds new parent=null -> new-1",
			"create docs-ds deep parent=new-1 -> new-2",
			"create docs-ds page parent=new-2 -> new-3",
			"create docs-ds top parent=null -> new-4",
			"create blog-ds post parent=null -> new-5",
			"upload setup.png",
			`update ${SETUP} setup cover=true`,
			`body ${SETUP}`,
			"body new-3",
			"body new-4",
			"body new-5",
			`trash ${GONE}`,
		]);
		expect(JSON.stringify(writer.bodies.get("new-3"))).toContain(`https://www.notion.so/${SETUP.replaceAll("-", "")}`);
		expect(run.lines.filter((line) => line.startsWith("Refused"))).toHaveLength(2);
		const final = run.saved.at(-1) ?? EMPTY_MIRROR_MANIFEST;
		expect(Object.keys(final.pages).sort()).toStrictEqual([
			"docs/blog/post.md",
			"docs/broken.md",
			"docs/gone-edited.md",
			"docs/guides/setup.md",
			"docs/new/deep/page.md",
			"docs/top.md",
			"docs/unchanged.md",
		]);
		expect(final.pages["docs/guides/setup.md"]).toMatchObject({ pageId: SETUP, notionEditedAt: WRITTEN_MS });
		expect(final.pages["docs/unchanged.md"]).toStrictEqual({ pageId: UNCHANGED, contentHash: unchangedHash, notionEditedAt: SEEN_MS });
	});

	it("only plans on a dry run: nothing is written to Notion or saved", async () => {
		const writer = new RecordingWriter();
		const run = options({ dryRun: true });

		const outcome = await mirrorRepoDocs(writer, repository(), TARGETS, manifest, run);

		expect(outcome.steps).toHaveLength(9);
		expect(writer.calls).toStrictEqual([]);
		expect(run.saved).toStrictEqual([]);
	});
});

describe("notionIndexOf", () => {
	it("indexes docs pages and folders by their full address, blog posts by Slug, and skips rows with no address", () => {
		const index = notionIndexOf(DOCS_ROWS, BLOG_ROWS);

		expect(index.bySlug.get("docs:guides/setup")).toBe(SETUP);
		expect(index.bySlug.get("folder:guides")).toBe(GUIDES);
		expect(index.bySlug.get("blog:old-post")).toBe(OLD_POST);
		expect([...index.bySlug.values()]).not.toContain(NO_SLUG);
		expect([...index.bySlug.values()]).not.toContain(UNTITLED_POST);
		expect(index.editedAt.get(GONE_EDITED)).toBe(Date.parse(LATER));
		expect(index.editedAt.size).toBe(DOCS_ROWS.length + BLOG_ROWS.length);
	});
});

describe("planPage", () => {
	const page: RepoPage = { file: "docs/a.md", collection: "docs", slug: "a", frontMatter: { title: "A", tags: [] }, body: "", section: null, order: null, contentHash: "now" };
	const index: NotionIndex = { editedAt: new Map([["page-a", SEEN_MS]]), bySlug: new Map() };
	const editedIndex: NotionIndex = { editedAt: new Map([["page-a", Date.parse(LATER)]]), bySlug: new Map() };
	const recorded = (contentHash: string): MirrorManifest => ({ version: 1, pages: { "docs/a.md": { pageId: "page-a", contentHash, notionEditedAt: SEEN_MS } } });
	const plain = { force: false, pulled: new Map<string, PulledPage>() };

	it("creates a page whose recorded Notion page is gone", () => {
		expect(planPage(page, recorded("now"), { editedAt: new Map(), bySlug: new Map() }, plain)).toStrictEqual({
			file: "docs/a.md",
			action: "create",
			pageId: null,
			reason: null,
		});
	});

	it("updates a changed file and leaves an unchanged one", () => {
		expect(planPage(page, recorded("before"), index, plain).action).toBe("update");
		expect(planPage(page, recorded("now"), index, plain).action).toBe("unchanged");
	});

	it("refuses a page edited in Notion since it was mirrored, and overwrites it with force even when the file is unchanged", () => {
		const refused = planPage(page, recorded("now"), editedIndex, plain);
		expect(refused.action).toBe("refuse");
		expect(refused.reason).toMatch(/^Edited in Notion since it was last mirrored/u);

		expect(planPage(page, recorded("now"), editedIndex, { ...plain, force: true }).action).toBe("update");
	});

	it("overwrites a never-mirrored page only with force", () => {
		const byAddress: NotionIndex = { editedAt: index.editedAt, bySlug: new Map([["docs:a", "page-a"]]) };

		expect(planPage(page, EMPTY_MIRROR_MANIFEST, byAddress, plain).reason).toMatch(/^A Notion page with this address exists but was never mirrored/u);
		expect(planPage(page, EMPTY_MIRROR_MANIFEST, byAddress, { ...plain, force: true }).action).toBe("update");
	});
});

describe("sortedManifest", () => {
	it("orders the pages by file", () => {
		const record = { pageId: "p", contentHash: "h", notionEditedAt: 1 };

		expect(Object.keys(sortedManifest({ version: 1, pages: { "docs/b.md": record, "docs/a.md": record } }).pages)).toStrictEqual(["docs/a.md", "docs/b.md"]);
	});
});

describe("NotionWriter mirror methods", () => {
	interface Call {
		readonly method: string;
		readonly url: string;
		readonly body: string;
	}

	function scripted(): { readonly writer: NotionWriter; readonly calls: Call[] } {
		const calls: Call[] = [];
		const client = new NotionClient("token", {
			fetch: (url, init): Promise<Response> => {
				const method = init?.method ?? "GET";
				const body = init?.body;
				calls.push({ method, url: String(url), body: isStringPrimitive(body) ? body : "" });
				const address = String(url);
				if (address.endsWith("/query")) {
					return Promise.resolve(new Response(JSON.stringify({ results: [row(SETUP, "setup")], has_more: false, next_cursor: null })));
				}
				if (method === "GET" && address.includes("/children")) {
					return Promise.resolve(new Response(JSON.stringify({ results: [{ id: "old-1", type: "paragraph" }], has_more: false, next_cursor: null })));
				}
				if (method === "GET") {
					return Promise.resolve(new Response(JSON.stringify({ last_edited_time: SEEN })));
				}
				return Promise.resolve(new Response(JSON.stringify({ id: "done", results: [{ id: "new-block" }] })));
			},
			sleep: (): Promise<void> => Promise.resolve(),
			now: (): number => 0,
			random: (): number => 0,
		});
		return { writer: new NotionWriter(client), calls };
	}

	const properties: PageProperties = {
		title: "T",
		slug: "t",
		description: null,
		author: null,
		section: null,
		order: null,
		tags: [],
		category: null,
		date: null,
		lastUpdated: null,
		tree: null,
	};

	it("lists a data source's rows and reads a page's last edit", async () => {
		const { writer } = scripted();

		await expect(writer.listPages("docs-ds")).resolves.toHaveLength(1);
		await expect(writer.editedAt(SETUP)).resolves.toBe(SEEN_MS);
	});

	it("updates a page's properties, with a cover only when given", async () => {
		const { writer, calls } = scripted();

		await writer.updatePage("page-1", properties, null);
		await writer.updatePage("page-1", properties, { type: "external", external: { url: "https://a.example/c.png" } });

		expect(calls.map((call) => `${call.method} ${call.url.replace(/^.*\/v1/u, "")}`)).toStrictEqual(["PATCH /pages/page-1", "PATCH /pages/page-1"]);
		expect(calls.at(0)?.body).not.toContain("cover");
		expect(calls.at(1)?.body).toContain('"cover"');
	});

	it("replaces a body by trashing every old block, then appending the new ones, and trashes a page", async () => {
		const { writer, calls } = scripted();

		await writer.replaceBody("page-1", [{ type: "paragraph", content: { rich_text: [] }, children: [] }]);
		await writer.trashPage("page-2");

		expect(calls.map((call) => `${call.method} ${call.url.replace(/^.*\/v1/u, "").replace(/\?.*$/u, "")}`)).toStrictEqual([
			"GET /blocks/page-1/children",
			"PATCH /blocks/old-1",
			"PATCH /blocks/page-1/children",
			"PATCH /pages/page-2",
		]);
		expect(calls.at(-1)?.body).toBe(JSON.stringify({ in_trash: true }));
	});
});
