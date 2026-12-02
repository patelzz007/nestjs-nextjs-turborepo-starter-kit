import { assetLink, PAGE_TITLE_TOKEN, pageLink } from "@workspace/docs-content/document";
import { MANIFEST_PATH, parseManifest, serialiseManifest } from "@workspace/docs-content/manifest";
import { BLOG_META_PATH, DOCS_META_PATH } from "@workspace/docs-content/navigation";
import { DOCS_SYNC_TEXT_MAX_LENGTH } from "@workspace/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { runSync } from "../run-sync.ts";
import { body, FakeSource, guide, MemoryStore, OPTIONS } from "./fakes.ts";

const FILE_A = "docs/guides/page-a.md";

describe("runSync, at its edges", () => {
	let source: FakeSource;
	let store: MemoryStore;

	beforeEach(() => {
		source = new FakeSource();
		store = new MemoryStore({ [DOCS_META_PATH]: JSON.stringify({ pages: ["--- Start ---", "README"] }), [BLOG_META_PATH]: JSON.stringify({ title: "Blog", pages: [] }) });
	});

	const pageB = guide({ sourceId: "page-b", title: "Page B", slug: "guides/page-b", order: 2 });

	it("with --adopt, writes, and does not delete, the file a removed page leaves to a new page at the same address", async () => {
		source.add(guide());
		await runSync(source, store, OPTIONS);

		source.remove("page-a");
		source.add(guide({ sourceId: "page-c", title: "Page C", sourceUrl: "https://tool.example/page-c" }));
		const { report } = await runSync(source, store, { ...OPTIONS, adopt: true });

		expect(report, JSON.stringify(report)).toMatchObject({ pagesRemoved: 1 });
		expect(store.text(FILE_A)).toContain("Page C");
	});

	it("names a listing failure that is not an Error as an unknown error", async () => {
		vi.spyOn(source, "list").mockRejectedValue("socket closed");

		const { report } = await runSync(source, store, OPTIONS);

		expect(report).toMatchObject({ status: "FAILED", errorSummary: "Could not list the published documents: unknown error" });
	});

	it("lets a store failure other than a corrupt manifest escape, rather than call the run blocked", async () => {
		vi.spyOn(store, "read").mockRejectedValue(new Error("disk unplugged"));

		await expect(runSync(source, store, OPTIONS)).rejects.toThrow("disk unplugged");
	});

	it("clips a held-back page's long reason to the report's limit", async () => {
		source.add(guide());
		vi.spyOn(source, "read").mockRejectedValue(new Error("x".repeat(DOCS_SYNC_TEXT_MAX_LENGTH * 2)));

		const { report } = await runSync(source, store, OPTIONS);

		const [first] = report.heldBack;
		const [issue] = first?.issues ?? [];
		expect(issue?.reason).toHaveLength(DOCS_SYNC_TEXT_MAX_LENGTH);
		expect(issue?.reason.endsWith("…")).toBe(true);
	});

	it("names a read or a download that fails with something other than an Error plainly", async () => {
		source.add(guide());
		source.add(pageB, body(`![x](${assetLink("img-1")})`, { assets: [{ assetKey: "img-1", url: "https://files.example/a.png" }] }));
		const read = source.read.bind(source);
		// A source's own client (a third-party SDK) may reject with something other than an Error.
		const unreadable = vi.fn<typeof source.read>().mockRejectedValue("gone");
		vi.spyOn(source, "read").mockImplementation((meta) => (meta.sourceId === "page-a" ? unreadable(meta) : read(meta)));
		vi.spyOn(source, "fetchAsset").mockRejectedValue("refused");

		const { report } = await runSync(source, store, OPTIONS);

		expect(report.heldBack.map((page) => page.issues.at(0)?.reason)).toEqual(["The page could not be read: unknown error", "The file could not be downloaded."]);
	});

	it("lists a page with no title or slug as an untitled page without an address", async () => {
		source.add(guide({ title: "", slug: null }));

		const { report } = await runSync(source, store, OPTIONS);

		expect(report.heldBack).toEqual([expect.objectContaining({ title: "Untitled page", slug: null })]);
	});

	it("blocks the batch when the manifest's history would redirect a live page", async () => {
		source.add(guide());
		source.add(pageB);
		await runSync(source, store, OPTIONS);
		const manifest = parseManifest(store.text(MANIFEST_PATH));
		const entries = manifest.entries.map((entry) => (entry.sourceId === "page-a" ? { ...entry, previousSlugs: ["guides/page-b"] } : entry));
		store.files.set(MANIFEST_PATH, serialiseManifest({ ...manifest, entries }));
		store.writes = 0;
		const { report } = await runSync(source, store, { ...OPTIONS, runId: "run-2" });

		expect(report.status).toBe("BLOCKED");
		expect(report.errorSummary).toContain("is a live page");
		expect(store.writes).toBe(0);
	});

	it("drops a page's tombstone when it is published again", async () => {
		source.add(guide());
		source.add(pageB);
		await runSync(source, store, OPTIONS);
		source.remove("page-b");
		await runSync(source, store, { ...OPTIONS, runId: "run-2" });
		expect(parseManifest(store.text(MANIFEST_PATH)).tombstones).toHaveLength(1);

		source.add(pageB);
		await runSync(source, store, { ...OPTIONS, runId: "run-3" });

		expect(parseManifest(store.text(MANIFEST_PATH)).tombstones).toEqual([]);
	});

	it("leaves a placeholder the source did not declare as it was written", async () => {
		source.add(guide(), body(`![x](${assetLink("ghost")}) [${PAGE_TITLE_TOKEN}](${pageLink("nowhere")})`));

		await runSync(source, store, OPTIONS);

		expect(store.text(FILE_A)).toContain("![x](ghost) [nowhere](../../nowhere)");
	});
});
