import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { NotionClient } from "../../notion-client.ts";
import {
	ImportCommand,
	liveImportCommandDependencies,
	repoDocsRepository,
	UnreadableImportStateError,
	UnreadableMirrorStateError,
	type ImportCommandDependencies,
} from "../import-command.ts";
import { applyHomeLayout, HomePageNotEmptyError } from "../notion-home.ts";
import { clearImportTargets, EMPTY_IMPORT_STATE, importRepoDocs, type ImportOutcome, type ImportState } from "../import-repo-docs.ts";
import { parseJson } from "@workspace/docs-content/json";

import { MirrorManifestSchema, mirrorRepoDocs, type MirrorOutcome } from "../mirror-repo-docs.ts";
import { NotionWriter, type DocsDatabases } from "../notion-writer.ts";

const DATABASES: DocsDatabases = { docsPublished: "docs-ds", blogPublished: "blog-ds", docsDrafts: "docs-drafts-ds", blogDrafts: "blog-drafts-ds" };
const FULL_ENVIRONMENT = { NOTION_WRITE_TOKEN: "write-token", NOTION_DOCS_DATA_SOURCE_ID: "docs-ds", NOTION_BLOG_DATA_SOURCE_ID: "blog-ds" };
const SAVED: ImportState = { pages: { "docs/a.md": "page-a" }, filled: ["docs/a.md"] };
const OUTCOME: ImportOutcome = { created: 2, filled: 1, skipped: ["docs/b.md"], reviews: ["docs/a.md: a table was flattened"] };
const MIRROR_OUTCOME: MirrorOutcome = {
	steps: [
		{ file: "docs/a.md", action: "update", pageId: "page-a", reason: null },
		{ file: "docs/b.md", action: "refuse", pageId: "page-b", reason: "edited" },
		{ file: "docs/c.md", action: "create", pageId: null, reason: null },
	],
	skipped: ["docs/broken.md"],
	reviews: ["docs/a.md: a table was flattened"],
};
/** One entry of the Notion → Git pull's manifest, as the pull wrote them. */
const PULLED_ENTRY = {
	source: "NOTION",
	sourceId: "page-p",
	sourceUrl: "https://app.notion.com/p/p",
	collection: "docs",
	slug: "p",
	title: "P",
	previousSlugs: [],
	section: "More Guides",
	order: 1,
	filePath: "docs/p.md",
	contentHash: "hash",
	converterVersion: 2,
	editedAt: 1795627920000,
	lastRunId: "run-1",
	links: [],
	assets: [],
};

/** A client that is never reached: every step that would call Notion is a test double. */
function idleClient(): NotionClient {
	return new NotionClient("token", {
		fetch: (): Promise<Response> => Promise.reject(new Error("no network in this test")),
		sleep: (): Promise<void> => Promise.resolve(),
		now: (): number => 0,
		random: (): number => 0,
	});
}

/** A writer whose database creation answers fixed ids. */
class SetupWriter extends NotionWriter {
	public constructor() {
		super(idleClient());
	}

	public override createDatabases(): Promise<DocsDatabases> {
		return Promise.resolve(DATABASES);
	}
}

interface Harness {
	readonly root: string;
	readonly lines: string[];
	readonly tokens: string[];
	readonly importDocs: ReturnType<typeof vi.fn<typeof importRepoDocs>>;
	readonly clearTargets: ReturnType<typeof vi.fn<typeof clearImportTargets>>;
	readonly layOut: ReturnType<typeof vi.fn<typeof applyHomeLayout>>;
	readonly mirrorDocs: ReturnType<typeof vi.fn<typeof mirrorRepoDocs>>;
	readonly command: (environment?: Readonly<Record<string, string>>) => ImportCommand;
}

async function harness(): Promise<Harness> {
	const root = await mkdtemp(path.join(tmpdir(), "docs-import-command-"));
	const lines: string[] = [];
	const tokens: string[] = [];
	const importDocs = vi.fn<typeof importRepoDocs>().mockResolvedValue(OUTCOME);
	const clearTargets = vi.fn<typeof clearImportTargets>(async (...call) => {
		const [, , options] = call;
		await options.saveState(EMPTY_IMPORT_STATE);
		return EMPTY_IMPORT_STATE;
	});
	const layOut = vi.fn<typeof applyHomeLayout>().mockResolvedValue("home-page");
	const mirrorDocs = vi.fn<typeof mirrorRepoDocs>(async (...call) => {
		const [, , , , options] = call;
		await options.saveManifest({
			version: 1,
			pages: { "docs/z.md": { pageId: "page-z", contentHash: "hz", notionEditedAt: 2 }, "docs/a.md": { pageId: "page-a", contentHash: "ha", notionEditedAt: 1 } },
		});
		return MIRROR_OUTCOME;
	});
	const dependencies = (environment: Readonly<Record<string, string>>): ImportCommandDependencies => ({
		repoRoot: root,
		environment,
		say: (line: string): void => {
			lines.push(line);
		},
		writerFor: (token: string): NotionWriter => {
			tokens.push(token);
			return new SetupWriter();
		},
		importDocs,
		clearTargets,
		layOut,
		mirrorDocs,
	});
	return {
		root,
		lines,
		tokens,
		importDocs,
		clearTargets,
		layOut,
		mirrorDocs,
		command: (environment = FULL_ENVIRONMENT): ImportCommand => new ImportCommand(dependencies(environment)),
	};
}

function artifact(root: string, name: string): Promise<string> {
	return readFile(path.join(root, ".artifacts/docs-sync", name), "utf8");
}

describe("repoDocsRepository", () => {
	it("lists the Markdown pages below docs/, sorted, without notes, generated files or sync state, and reads them", async () => {
		const root = await mkdtemp(path.join(tmpdir(), "docs-import-repository-"));
		for (const folder of ["guides", "history", "generated", "sync"]) {
			await mkdir(path.join(root, "docs", folder), { recursive: true });
		}
		for (const file of ["guides/b.md", "a.md", "history/note.md", "generated/api.md", "sync/state.md", "cover.webp"]) {
			await writeFile(path.join(root, "docs", file), file);
		}
		const repository = repoDocsRepository(root);

		await expect(repository.listMarkdown()).resolves.toStrictEqual(["docs/a.md", "docs/guides/b.md"]);
		await expect(repository.read("docs/a.md")).resolves.toBe("a.md");
		await expect(repository.readBytes("docs/cover.webp")).resolves.toStrictEqual(new Uint8Array(Buffer.from("cover.webp")));
	});
});

describe("ImportCommand setup", () => {
	it("refuses to start without the parent page", async () => {
		const { command } = await harness();

		await expect(command().execute(["setup"])).rejects.toThrow("--parent <page id>");
	});

	it("creates the databases with the write token, prints their ids, and lays out the page as it is", async () => {
		const { lines, tokens, layOut, command } = await harness();

		await command({ NOTION_WRITE_TOKEN: "write-token" }).execute(["setup", "--parent", "parent-page"]);

		expect(tokens).toStrictEqual(["write-token"]);
		expect(lines).toStrictEqual([
			"Created the four databases. Share the two Published ones with the read-only integration, then set:",
			"NOTION_DOCS_DATA_SOURCE_ID=docs-ds",
			"NOTION_BLOG_DATA_SOURCE_ID=blog-ds",
			"Drafts (never shared with the integration): docs docs-drafts-ds, blog blog-drafts-ds",
		]);
		expect(layOut.mock.calls.at(0)?.at(1)).toStrictEqual({ docs: "docs-ds", blog: "blog-ds" });
		expect(layOut.mock.calls.at(0)?.at(2)).toMatchObject({ replace: false });
	});

	it("says how to lay out a page that already has content, instead of failing the setup", async () => {
		const { lines, layOut, command } = await harness();
		layOut.mockRejectedValue(new HomePageNotEmptyError(2));

		await command().execute(["setup", "--parent", "parent-page"]);

		expect(lines.at(-1)).toBe(`The page was not laid out: ${new HomePageNotEmptyError(2).message} (pnpm docs:notion:layout --replace)`);
	});

	it("throws any other layout failure", async () => {
		const { layOut, command } = await harness();
		layOut.mockRejectedValue(new Error("Notion is down"));

		await expect(command().execute(["setup", "--parent", "parent-page"])).rejects.toThrow("Notion is down");
	});
});

describe("ImportCommand layout and drop", () => {
	it("lays out the Published databases' page, replacing what is there only with --replace", async () => {
		const { layOut, command } = await harness();

		await command().execute(["layout"]);
		await command().execute(["layout", "--replace"]);

		expect(layOut.mock.calls.map((call) => call.at(2))).toMatchObject([{ replace: false }, { replace: true }]);
		expect(layOut.mock.calls.at(0)?.at(1)).toStrictEqual({ docs: "docs-ds", blog: "blog-ds" });
	});

	it("needs both Published data source ids", async () => {
		const { command } = await harness();

		await expect(command({ NOTION_WRITE_TOKEN: "write-token" }).execute(["layout"])).rejects.toThrow("NOTION_DOCS_DATA_SOURCE_ID");
	});

	it("drops both Published databases, saves the empty progress, and says the next import starts from scratch", async () => {
		const { root, lines, clearTargets, command } = await harness();

		await command().execute(["drop"]);

		expect(clearTargets.mock.calls.at(0)?.at(1)).toStrictEqual({ docs: "docs-ds", blog: "blog-ds" });
		expect(JSON.parse(await artifact(root, "import-state.json"))).toStrictEqual(EMPTY_IMPORT_STATE);
		expect(lines).toStrictEqual(["Both Published databases are empty. `pnpm docs:import` starts from scratch."]);
	});

	it("takes no options for drop", async () => {
		const { command } = await harness();

		await expect(command().execute(["drop", "--fresh"])).rejects.toThrow("Unknown option");
	});
});

describe("ImportCommand import", () => {
	it("starts a first import from nothing, writes the review list and prints the counts", async () => {
		const { root, lines, importDocs, command } = await harness();

		await command().execute([]);

		const [, , targets, start, options] = importDocs.mock.calls.at(0) ?? [];
		expect(targets).toStrictEqual({ docs: "docs-ds", blog: "blog-ds" });
		expect(start).toStrictEqual(EMPTY_IMPORT_STATE);
		expect(options?.only).toStrictEqual([]);
		await options?.saveState(SAVED);
		expect(JSON.parse(await artifact(root, "import-state.json"))).toStrictEqual(SAVED);
		await expect(artifact(root, "import-review.md")).resolves.toBe("# Import review\n\n- docs/a.md: a table was flattened\n");
		expect(lines).toStrictEqual([`Created 2, filled 1, skipped 1. To check by hand: 1 (${path.join(root, ".artifacts/docs-sync/import-review.md")}).`]);
	});

	it("resumes from the saved progress, for the named slugs only", async () => {
		const { root, importDocs, command } = await harness();
		await mkdir(path.join(root, ".artifacts/docs-sync"), { recursive: true });
		await writeFile(path.join(root, ".artifacts/docs-sync/import-state.json"), JSON.stringify(SAVED));

		await command().execute(["import", "--only", "guides/a", "--only", "guides/b"]);

		expect(importDocs.mock.calls.at(0)?.at(3)).toStrictEqual(SAVED);
		expect(importDocs.mock.calls.at(0)?.at(4)).toMatchObject({ only: ["guides/a", "guides/b"] });
	});

	it("stops, rather than create every page again, when the saved progress is unreadable", async () => {
		const { root, importDocs, command } = await harness();
		await mkdir(path.join(root, ".artifacts/docs-sync"), { recursive: true });
		await writeFile(path.join(root, ".artifacts/docs-sync/import-state.json"), "{ not json");

		await expect(command().execute(["--only", "guides/a"])).rejects.toThrow(UnreadableImportStateError);
		expect(importDocs).not.toHaveBeenCalled();
	});

	it("stops when the saved progress is valid JSON of the wrong shape", async () => {
		const { root, importDocs, command } = await harness();
		await mkdir(path.join(root, ".artifacts/docs-sync"), { recursive: true });
		await writeFile(path.join(root, ".artifacts/docs-sync/import-state.json"), JSON.stringify({ pages: "nope" }));

		await expect(command().execute(["import"])).rejects.toThrow("--fresh");
		expect(importDocs).not.toHaveBeenCalled();
	});

	it("stops when the saved progress cannot be opened at all", async () => {
		const { root, importDocs, command } = await harness();
		// A folder where the file should be: reading it fails with something other than "not found".
		await mkdir(path.join(root, ".artifacts/docs-sync/import-state.json"), { recursive: true });

		await expect(command().execute(["import"])).rejects.toThrow();
		expect(importDocs).not.toHaveBeenCalled();
	});

	it("starts from nothing on a first run, when there is no saved progress", async () => {
		const { importDocs, command } = await harness();

		await command().execute(["import"]);

		expect(importDocs.mock.calls.at(0)?.at(3)).toStrictEqual(EMPTY_IMPORT_STATE);
	});

	it("empties both Published databases first with --fresh, and imports from what that leaves", async () => {
		const { clearTargets, importDocs, command } = await harness();

		await command().execute(["import", "--fresh"]);

		expect(clearTargets).toHaveBeenCalledOnce();
		expect(importDocs.mock.calls.at(0)?.at(3)).toStrictEqual(EMPTY_IMPORT_STATE);
	});
});

describe("liveImportCommandDependencies", () => {
	it("wires the process's output and environment, a live writer per token, and the real import steps", () => {
		const out = vi.spyOn(process.stdout, "write").mockReturnValue(true);
		const live = liveImportCommandDependencies("/repo");

		live.say("hello");

		expect(out).toHaveBeenCalledWith("hello\n");
		expect(live.repoRoot).toBe("/repo");
		expect(live.environment).toBe(process.env);
		expect(live.writerFor("token")).toBeInstanceOf(NotionWriter);
		expect(live.importDocs).toBe(importRepoDocs);
		expect(live.clearTargets).toBe(clearImportTargets);
		expect(live.layOut).toBe(applyHomeLayout);
		expect(live.mirrorDocs).toBe(mirrorRepoDocs);
	});
});

describe("ImportCommand publish", () => {
	async function writeRepoFile(root: string, file: string, text: string): Promise<void> {
		await mkdir(path.dirname(path.join(root, file)), { recursive: true });
		await writeFile(path.join(root, file), text);
	}

	it("mirrors from nothing, saves the manifest sorted by file, and reports the counts and the review list", async () => {
		const { root, lines, tokens, mirrorDocs, command } = await harness();

		await command().execute(["publish"]);

		expect(tokens).toStrictEqual(["write-token"]);
		const [, , targets, manifest, options] = mirrorDocs.mock.calls.at(0) ?? [];
		expect(targets).toStrictEqual({ docs: "docs-ds", blog: "blog-ds" });
		expect(manifest).toStrictEqual({ version: 1, pages: {} });
		expect(options).toMatchObject({ dryRun: false, force: false });
		expect(options?.pulled.size).toBe(0);
		const saved = await readFile(path.join(root, "docs/notion-sync/manifest.json"), "utf8");
		expect(Object.keys(MirrorManifestSchema.parse(parseJson(saved)).pages)).toStrictEqual(["docs/a.md", "docs/z.md"]);
		expect(saved.endsWith("}\n")).toBe(true);
		await expect(artifact(root, "mirror-review.md")).resolves.toBe("# Mirror review\n\n- docs/a.md: a table was flattened\n");
		expect(lines.at(-1)).toBe("create 1, update 1, unchanged 0, trash 0, refuse 1; skipped 1; to check by hand: 1.");
	});

	it("passes --dry-run and --force through, reads the saved manifest and the pull's pages, and says nothing was written", async () => {
		const { root, lines, mirrorDocs, command } = await harness();
		const manifest = { version: 1, pages: { "docs/a.md": { pageId: "page-a", contentHash: "ha", notionEditedAt: 1 } } };
		await writeRepoFile(root, "docs/notion-sync/manifest.json", JSON.stringify(manifest));
		await writeRepoFile(root, "docs/sync/manifest.json", JSON.stringify({ version: 1, entries: [PULLED_ENTRY], tombstones: [] }));

		await command().execute(["publish", "--dry-run", "--force"]);

		const [, , , given, options] = mirrorDocs.mock.calls.at(0) ?? [];
		expect(given).toStrictEqual(manifest);
		expect(options).toMatchObject({ dryRun: true, force: true });
		expect(options?.pulled.get("docs/p.md")).toStrictEqual({ pageId: "page-p", editedAt: 1795627920000 });
		expect(lines.at(-1)).toMatch(/^Dry run \(nothing written\): would create 1, /u);
	});

	it("stops on a mirror manifest or a pull manifest it cannot read, instead of matching pages by address alone", async () => {
		const { root, mirrorDocs, command } = await harness();
		await writeRepoFile(root, "docs/notion-sync/manifest.json", "{ not json");

		await expect(command().execute(["publish"])).rejects.toBeInstanceOf(UnreadableMirrorStateError);

		await writeRepoFile(root, "docs/notion-sync/manifest.json", JSON.stringify({ version: 1, pages: {} }));
		await writeRepoFile(root, "docs/sync/manifest.json", JSON.stringify({ version: 1, entries: [{ filePath: "docs/p.md" }], tombstones: [] }));
		await expect(command().execute(["publish"])).rejects.toThrow(/docs\/sync\/manifest\.json cannot be read/u);
		expect(mirrorDocs).not.toHaveBeenCalled();
	});

	it("throws a read error other than a missing file as it is", async () => {
		const { root, command } = await harness();
		await mkdir(path.join(root, "docs/notion-sync/manifest.json"), { recursive: true });

		await expect(command().execute(["publish"])).rejects.toMatchObject({ code: "EISDIR" });
	});
});
