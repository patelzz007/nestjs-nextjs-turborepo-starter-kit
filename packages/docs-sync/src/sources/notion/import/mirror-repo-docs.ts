import { z } from "zod";

import { normalisePageId } from "../notion-rich-text.ts";
import type { NotionPage } from "../notion-schemas.ts";
import { treeRowOf } from "../notion-source.ts";
import { placementOf, type TreeRow } from "../notion-tree.ts";
import {
	folderOf,
	folderProperties,
	foldersFor,
	notionBodyOf,
	notionCoverOf,
	pagePropertiesOf,
	readRepoPages,
	type ImportRepository,
	type ImportTargets,
	type RepoPage,
} from "./import-repo-docs.ts";
import type { NotionWriter } from "./notion-writer.ts";

/**
 * The Git → Notion mirror (ADR 104, `pnpm docs:sync`). Git owns the docs; Notion holds a copy people read.
 *
 * Each repository page is matched to its Notion page by, in order: this mirror's manifest, the Notion → Git pull's
 * manifest (the pages that were pulled from Notion before Git took over), and the page's address in Notion's folder
 * tree. A page is created when none matches, updated when its file changed, and left alone when it did not. A page
 * whose file was deleted goes to Notion's trash (restorable for 30 days).
 *
 * Nothing in Notion is overwritten without checking it first: when a page was edited in Notion after this mirror (or
 * the pull) last saw it, or exists in Notion but was never mirrored, the page is refused and listed, and only
 * `--force` overwrites it. Notion keeps edit times to the minute, so an edit made in the same minute as a mirror
 * write is not seen.
 *
 * The manifest is saved after every page, so a stopped run resumes without creating a page twice.
 */

/** The mirror's state, committed beside the docs: which Notion page each file is, and what was last written to it. */
export const MIRROR_MANIFEST_PATH = "docs/notion-sync/manifest.json";
const MIRROR_MANIFEST_VERSION = 1;
/** A content hash no page has: a page created but not yet filled. */
const UNFILLED_HASH = "";

const MirroredPageSchema = z
	.object({
		/** The Notion page this file is mirrored to. */
		pageId: z.string().min(1),
		/** The page's `contentHash` when it was last written to Notion. */
		contentHash: z.string(),
		/** Notion's last-edited time straight after that write, in epoch ms. */
		notionEditedAt: z.number().int(),
	})
	.strict();
export type MirroredPage = z.output<typeof MirroredPageSchema>;

export const MirrorManifestSchema = z.object({ version: z.literal(MIRROR_MANIFEST_VERSION), pages: z.record(z.string(), MirroredPageSchema) }).strict();
export type MirrorManifest = z.output<typeof MirrorManifestSchema>;

/** Nothing mirrored yet. */
export const EMPTY_MIRROR_MANIFEST: MirrorManifest = { version: MIRROR_MANIFEST_VERSION, pages: {} };

/** A page an earlier Notion → Git pull wrote: its Notion page, and when Notion last changed it at that pull. */
export interface PulledPage {
	readonly pageId: string;
	readonly editedAt: number;
}

/** What the mirror does with one file. */
export type MirrorAction = "create" | "update" | "unchanged" | "refuse" | "trash";

/** One file's step: what happens, to which Notion page, and why when it is refused. */
export interface MirrorStep {
	readonly file: string;
	readonly action: MirrorAction;
	readonly pageId: string | null;
	readonly reason: string | null;
}

export interface MirrorOptions {
	/** Plan and report only: nothing is written to Notion or to the manifest. */
	readonly dryRun: boolean;
	/** Overwrite pages edited in Notion, or never mirrored, instead of refusing them. */
	readonly force: boolean;
	/** The pull's pages, by file. */
	readonly pulled: ReadonlyMap<string, PulledPage>;
	/** Called after each change, so a stopped run resumes where it was. */
	readonly saveManifest: (manifest: MirrorManifest) => Promise<void>;
	readonly say: (line: string) => void;
}

export interface MirrorOutcome {
	readonly steps: readonly MirrorStep[];
	readonly skipped: readonly string[];
	readonly reviews: readonly string[];
}

/** What Notion holds now: each page's last edit, and the page or folder at each address. */
export interface NotionIndex {
	readonly editedAt: ReadonlyMap<string, number>;
	readonly bySlug: ReadonlyMap<string, string>;
}

type AddressKind = "docs" | "blog" | "folder";

const NEVER_MIRRORED =
	"A Notion page with this address exists but was never mirrored or pulled from Git, so what it holds is unknown. Check it, then run with --force to overwrite it.";
const EDITED_IN_NOTION = "Edited in Notion since it was last mirrored. Copy anything worth keeping into the Git file, then run with --force to overwrite it.";

/**
 * The index key of an address.
 *
 * **Design:** pure; docs pages, blog posts and folders never share a key.
 */
function addressKey(kind: AddressKind, slug: string): string {
	return `${kind}:${slug}`;
}

/**
 * Indexes what Notion holds: every docs row (page or folder) by its full address in the folder tree, every blog post
 * by its Slug, and every row's last edit.
 *
 * **How to use:** `notionIndexOf(await writer.listPages(docs), await writer.listPages(blog))`.
 * **Where to use:** the mirror; tests.
 * **Design:** pure; reuses the pull's tree reading (`treeRowOf`, `placementOf`), so both directions agree on addresses.
 */
export function notionIndexOf(docsRows: readonly NotionPage[], blogRows: readonly NotionPage[]): NotionIndex {
	const editedAt = new Map<string, number>();
	const bySlug = new Map<string, string>();
	const docsTree = docsRows.map((row): { readonly row: NotionPage; readonly tree: TreeRow } => ({ row, tree: treeRowOf(row) }));
	const rowsById = new Map(docsTree.map(({ tree }): [string, TreeRow] => [tree.id, tree]));
	for (const { row, tree } of docsTree) {
		editedAt.set(tree.id, Date.parse(row.last_edited_time));
		const { slug } = placementOf(tree, rowsById);
		if (slug !== null) {
			bySlug.set(addressKey(tree.kind === "folder" ? "folder" : "docs", slug), tree.id);
		}
	}
	for (const row of blogRows) {
		const tree = treeRowOf(row);
		editedAt.set(tree.id, Date.parse(row.last_edited_time));
		if (tree.ownSlug !== null) {
			bySlug.set(addressKey("blog", tree.ownSlug), tree.id);
		}
	}
	return { editedAt, bySlug };
}

/**
 * A step with no reason.
 *
 * **Design:** small factory.
 */
function step(file: string, action: MirrorAction, pageId: string | null): MirrorStep {
	return { file, action, pageId, reason: null };
}

/**
 * Whether Notion's copy may be overwritten: it was last seen at `baseline` and not edited since (or `force`).
 * Answers the refusal reason, or null when it may.
 *
 * **Design:** pure; the one place the overwrite rule lives.
 */
function overwriteRefusal(liveEditedAt: number, baseline: number | undefined, force: boolean): string | null {
	if (force) {
		return null;
	}
	if (baseline === undefined) {
		return NEVER_MIRRORED;
	}
	return liveEditedAt > baseline ? EDITED_IN_NOTION : null;
}

/**
 * What the mirror does with one repository page.
 *
 * **How to use:** `planPage(page, manifest, index, options)`.
 * **Where to use:** the mirror; tests.
 * **Design:** pure; match by manifest, then pull, then address; never overwrite unseen edits.
 */
export function planPage(page: RepoPage, manifest: MirrorManifest, index: NotionIndex, options: Pick<MirrorOptions, "force" | "pulled">): MirrorStep {
	const record = manifest.pages[page.file];
	const pulled = options.pulled.get(page.file);
	const known = record?.pageId ?? pulled?.pageId ?? index.bySlug.get(addressKey(page.collection, page.slug));
	const pageId = known === undefined ? null : normalisePageId(known);
	const liveEditedAt = pageId === null ? undefined : index.editedAt.get(pageId);
	if (pageId === null || liveEditedAt === undefined) {
		return step(page.file, "create", null);
	}
	const refusal = overwriteRefusal(liveEditedAt, record?.notionEditedAt ?? pulled?.editedAt, options.force);
	if (refusal !== null) {
		return { file: page.file, action: "refuse", pageId, reason: refusal };
	}
	const unseenEdit = record === undefined || liveEditedAt > record.notionEditedAt;
	return step(page.file, !unseenEdit && record.contentHash === page.contentHash ? "unchanged" : "update", pageId);
}

/**
 * What the mirror does with a file it mirrored before that is no longer in the repository: trash its page, unless
 * Notion's copy was edited since (or the page is already gone, when only the record goes).
 *
 * **How to use:** `planRemoval(file, record, index, force)`.
 * **Where to use:** the mirror; tests.
 * **Design:** pure; the same overwrite rule as an update.
 */
export function planRemoval(file: string, record: MirroredPage, index: NotionIndex, force: boolean): MirrorStep {
	const pageId = normalisePageId(record.pageId);
	const liveEditedAt = index.editedAt.get(pageId);
	if (liveEditedAt === undefined) {
		return step(file, "trash", null);
	}
	const refusal = overwriteRefusal(liveEditedAt, record.notionEditedAt, force);
	return refusal === null ? step(file, "trash", pageId) : { file, action: "refuse", pageId, reason: refusal };
}

/**
 * The manifest with its pages sorted by file, so a saved manifest diffs cleanly.
 *
 * **How to use:** `JSON.stringify(sortedManifest(manifest), null, "\t")`.
 * **Where to use:** saving the manifest.
 * **Design:** pure.
 */
export function sortedManifest(manifest: MirrorManifest): MirrorManifest {
	const entries = Object.entries(manifest.pages).sort(([left], [right]) => left.localeCompare(right));
	return { version: manifest.version, pages: Object.fromEntries(entries) };
}

/**
 * One mirror run: read the repository and Notion, plan every file, then (unless a dry run) create missing folders,
 * create new pages, write changed ones and trash removed ones, saving the manifest after every page.
 *
 * **Design:** Method Object with resumable state; collaborators injected (DIP).
 */
class Mirror {
	private readonly _writer: NotionWriter;
	private readonly _repository: ImportRepository;
	private readonly _targets: ImportTargets;
	private readonly _options: MirrorOptions;
	private readonly _pages: Record<string, MirroredPage>;
	private readonly _reviews: string[] = [];

	/**
	 * @param writer the Notion writer
	 * @param repository the repository reader
	 * @param targets the Published data sources
	 * @param manifest what was mirrored so far (copied, never mutated)
	 * @param options dry run, force, the pull's pages, the manifest saver and output
	 *
	 * **Design:** constructor injection.
	 */
	public constructor(writer: NotionWriter, repository: ImportRepository, targets: ImportTargets, manifest: MirrorManifest, options: MirrorOptions) {
		this._writer = writer;
		this._repository = repository;
		this._targets = targets;
		this._options = options;
		this._pages = { ...manifest.pages };
	}

	/**
	 * Plans every file, reports the plan, and carries it out unless this is a dry run.
	 *
	 * **Design:** create before fill, so links between new pages resolve.
	 */
	public async run(): Promise<MirrorOutcome> {
		const { pages, skipped } = await readRepoPages(this._repository, []);
		const index = notionIndexOf(await this._writer.listPages(this._targets.docs), await this._writer.listPages(this._targets.blog));
		const manifest: MirrorManifest = { version: MIRROR_MANIFEST_VERSION, pages: this._pages };
		const present = new Set([...pages.map((page) => page.file), ...skipped]);
		const pageSteps = pages.map((page) => ({ page, step: planPage(page, manifest, index, this._options) }));
		const removals = Object.entries(this._pages)
			.filter(([file]) => !present.has(file))
			.map(([file, record]) => planRemoval(file, record, index, this._options.force));
		const steps = [...pageSteps.map(({ step: planned }) => planned), ...removals];
		for (const planned of steps.filter((candidate) => candidate.action === "refuse")) {
			this._options.say(`Refused ${planned.file}: ${String(planned.reason)}`);
		}
		if (this._options.dryRun) {
			return { steps, skipped, reviews: this._reviews };
		}
		const writes = pageSteps.filter(({ step: planned }) => planned.action === "create" || planned.action === "update");
		const folders = await this.ensureFolders(
			writes.flatMap(({ page }) => (page.collection === "docs" ? [page.slug] : [])),
			index,
		);
		const pageIds: Record<string, string> = Object.fromEntries(
			pageSteps.flatMap(({ page, step: planned }): [string, string][] => (planned.pageId === null ? [] : [[page.file, planned.pageId]])),
		);
		const targets: { readonly page: RepoPage; readonly pageId: string; readonly existed: boolean }[] = [];
		for (const { page, step: planned } of writes) {
			const pageId = planned.pageId ?? (await this.create(page, folders));
			pageIds[page.file] = pageId;
			targets.push({ page, pageId, existed: planned.pageId !== null });
		}
		for (const { page, pageId, existed } of targets) {
			await this.write(page, pageId, existed, pageIds, folders);
		}
		for (const removal of removals) {
			await this.remove(removal);
		}
		return { steps, skipped, reviews: this._reviews };
	}

	/**
	 * Every folder the written docs pages need, parents first: found in Notion's tree, or created.
	 *
	 * **Design:** folders are found by address, so a folder Notion already has is never created twice.
	 */
	private async ensureFolders(slugs: readonly string[], index: NotionIndex): Promise<ReadonlyMap<string, string>> {
		const folders = new Map<string, string>();
		for (const folder of foldersFor(slugs)) {
			const parent = folderOf(folder);
			const parentId = parent === null ? null : folders.get(parent);
			const found = index.bySlug.get(addressKey("folder", folder));
			if (found !== undefined) {
				folders.set(folder, found);
				continue;
			}
			folders.set(folder, await this._writer.createPage(this._targets.docs, folderProperties(folder, parentId), null));
			this._options.say(`Created folder ${folder}`);
		}
		return folders;
	}

	/**
	 * Creates a new page (properties and cover, no body yet) and records it as not yet filled.
	 *
	 * **Design:** recorded straight away, so a stopped run updates this page instead of creating it again.
	 */
	private async create(page: RepoPage, folders: ReadonlyMap<string, string>): Promise<string> {
		const target = page.collection === "blog" ? this._targets.blog : this._targets.docs;
		const pageId = await this._writer.createPage(
			target,
			pagePropertiesOf(page, this.folderIdOf(page, folders)),
			await notionCoverOf(this._writer, this._repository, page, this._reviews),
		);
		await this.record(page.file, pageId, UNFILLED_HASH);
		this._options.say(`Created ${page.file}`);
		return pageId;
	}

	/**
	 * Writes a page's properties (when it existed already) and its body, then records what was written.
	 *
	 * **Design:** the body is replaced whole; the old blocks go to Notion's trash.
	 */
	private async write(page: RepoPage, pageId: string, existed: boolean, pageIds: Readonly<Record<string, string>>, folders: ReadonlyMap<string, string>): Promise<void> {
		if (existed) {
			await this._writer.updatePage(pageId, pagePropertiesOf(page, this.folderIdOf(page, folders)), await notionCoverOf(this._writer, this._repository, page, this._reviews));
		}
		await this._writer.replaceBody(pageId, await notionBodyOf(this._writer, this._repository, page, pageIds, this._reviews));
		await this.record(page.file, pageId, page.contentHash);
		this._options.say(`${existed ? "Updated" : "Filled"} ${page.file}`);
	}

	/**
	 * Trashes a removed file's page (when Notion still has it) and forgets the file. A refused removal is kept.
	 *
	 * **Design:** restorable (Notion's trash).
	 */
	private async remove(removal: MirrorStep): Promise<void> {
		if (removal.action !== "trash") {
			return;
		}
		if (removal.pageId !== null) {
			await this._writer.trashPage(removal.pageId);
		}
		Reflect.deleteProperty(this._pages, removal.file);
		await this._options.saveManifest({ version: MIRROR_MANIFEST_VERSION, pages: this._pages });
		this._options.say(`Trashed the page of ${removal.file}`);
	}

	/**
	 * The folder row a docs page sits in; null at the top or for a blog post.
	 *
	 * **Design:** reads the folders resolved for this run.
	 */
	private folderIdOf(page: RepoPage, folders: ReadonlyMap<string, string>): string | null | undefined {
		const folder = page.collection === "docs" ? folderOf(page.slug) : null;
		return folder === null ? null : folders.get(folder);
	}

	/**
	 * Records what was just written to a page, with Notion's edit time after the write, and saves the manifest.
	 *
	 * **Design:** the one writer of manifest records (Single Responsibility).
	 */
	private async record(file: string, pageId: string, contentHash: string): Promise<void> {
		this._pages[file] = { pageId, contentHash, notionEditedAt: await this._writer.editedAt(pageId) };
		await this._options.saveManifest({ version: MIRROR_MANIFEST_VERSION, pages: this._pages });
	}
}

/**
 * Mirrors the repository's pages to Notion. Safe to run again: unchanged pages are left alone.
 *
 * **How to use:** `await mirrorRepoDocs(writer, repository, targets, manifest, { dryRun, force, pulled, saveManifest, say })`.
 * **Where to use:** the `publish` subcommand (`pnpm docs:sync`).
 * **Design:** Facade over the {@link Mirror} method object.
 */
export function mirrorRepoDocs(
	writer: NotionWriter,
	repository: ImportRepository,
	targets: ImportTargets,
	manifest: MirrorManifest,
	options: MirrorOptions,
): Promise<MirrorOutcome> {
	return new Mirror(writer, repository, targets, manifest, options).run();
}
