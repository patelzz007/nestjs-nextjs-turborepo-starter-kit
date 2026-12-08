import { createHash } from "node:crypto";
import path from "node:path";

import { parseNavigation } from "@workspace/docs-content/navigation";
import { filePathFor, isSafeSlug } from "@workspace/docs-content/slug";
import type { DocsCollection } from "@workspace/docs-content/document";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

import { markdownToNotion, type NotionBlockInput } from "./markdown-to-notion.ts";
import type { NotionWriter, PageProperties } from "./notion-writer.ts";

/**
 * The one-time import of the repository's pages into Notion (plan §15, phase 2). It reads the repository and never
 * changes it: pages become generated only when the first pull adopts them (`pnpm docs:pull --adopt`, the optional
 * mode where Notion owns the docs). Keeping Notion up to date afterwards is the mirror's job (`mirror-repo-docs.ts`).
 *
 * The repository's folders become folder rows of Docs Published, each page sits in its folder, and a row's Slug is
 * only its own part of the address (`notion-tree.ts`). Then two passes, because a link needs the page it points at
 * to exist: create every page, then fill each in. It can be stopped and started: `ImportState` records what is
 * done, and a folder or page is never created twice.
 */

const FRONT_MATTER_PATTERN = /^---\r?\n(?<yaml>[\s\S]*?)\r?\n---(?:\r?\n|$)(?<body>[\s\S]*)$/u;
const SECTION_PATTERN = /^--- (?<label>.+) ---$/u;
const IMAGE_CONTENT_TYPES: Readonly<Record<string, string>> = {
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
};
const MARKDOWN_EXTENSION = ".md";
const DEFAULT_SECTION = "More Guides";
const HTTPS_PREFIX = "https://";
const DOCS_ROUTE_PREFIX = "/docs/";
const BLOG_ROUTE_PREFIX = "/blog/";
const NOTION_PAGE_URL = "https://www.notion.so/";
const MS_PER_ISO_DATE = 10;
const SLUG_SEPARATOR = "/";
const DOCS_FOLDER_PREFIX = "docs/";

const FrontMatterSchema = z.object({
	title: z.string().min(1),
	description: z.string().optional(),
	author: z.string().optional(),
	tags: z.array(z.string()).default([]),
	coverImage: z.string().optional(),
	category: z.string().optional(),
	date: z.number().int().optional(),
	lastUpdated: z.number().int().optional(),
});
type FrontMatter = z.output<typeof FrontMatterSchema>;

/**
 * An epoch-ms front matter date as Notion's date property takes it (`YYYY-MM-DD`).
 *
 * **Design:** pure; UTC, so the date never shifts with the machine's time zone.
 */
function isoDate(epochMs: number | undefined): string | null {
	return epochMs === undefined ? null : new Date(epochMs).toISOString().slice(0, MS_PER_ISO_DATE);
}

/** What the import remembers between runs. */
export const ImportStateSchema = z.object({
	/** Repository file → Notion page id. */
	pages: z.record(z.string(), z.string()),
	/** Repository files whose body is in Notion. */
	filled: z.array(z.string()),
});
export type ImportState = z.output<typeof ImportStateSchema>;

/** The repository, as the import reads it. */
export interface ImportRepository {
	listMarkdown(): Promise<readonly string[]>;
	read(file: string): Promise<string>;
	readBytes(file: string): Promise<Uint8Array<ArrayBuffer>>;
}

export interface ImportTargets {
	readonly docs: string;
	readonly blog: string;
}

export interface ImportOptions {
	/** Only these slugs: a pilot of a few pages. Empty imports everything. */
	readonly only: readonly string[];
	/** Called after each change, so a stopped import resumes where it was. */
	readonly saveState: (state: ImportState) => Promise<void>;
	readonly say: (line: string) => void;
}

export interface ImportOutcome {
	readonly created: number;
	readonly filled: number;
	readonly skipped: readonly string[];
	readonly reviews: readonly string[];
}

/** One repository page as the import and the mirror read it. */
export interface RepoPage {
	readonly file: string;
	readonly collection: DocsCollection;
	readonly slug: string;
	readonly frontMatter: FrontMatter;
	readonly body: string;
	readonly section: string | null;
	readonly order: number | null;
	/** SHA-256 of the whole file and its sidebar place: the mirror republishes a page only when this changes. */
	readonly contentHash: string;
}

/** The repository's pages, and the files that could not be read as one. */
export interface RepoPages {
	readonly pages: readonly RepoPage[];
	readonly skipped: readonly string[];
}

/**
 * Whether a repository file is a blog post or a guide.
 *
 * **Design:** pure; the folder decides.
 */
function collectionOf(file: string): DocsCollection {
	return file.startsWith("docs/blog/") ? "blog" : "docs";
}

/**
 * A file's slug: its path under its collection's folder, without `.md`.
 *
 * **Design:** pure; the inverse of `filePathFor`.
 */
function slugOf(file: string, collection: DocsCollection): string {
	const prefix = collection === "blog" ? "docs/blog/" : "docs/";
	return file.slice(prefix.length, -MARKDOWN_EXTENSION.length);
}

/**
 * Each listed guide's section and position in the sidebar.
 *
 * **Design:** pure; section markers in the sidebar list start a new section.
 */
function navigationPlaces(sidebar: string): ReadonlyMap<string, { readonly section: string; readonly order: number }> {
	const places = new Map<string, { readonly section: string; readonly order: number }>();
	let section = DEFAULT_SECTION;
	let order = 0;
	for (const page of parseNavigation(sidebar).pages) {
		const label = SECTION_PATTERN.exec(page)?.groups?.label;
		if (label === undefined) {
			order += 1;
			places.set(page, { section, order });
		} else {
			section = label;
		}
	}
	return places;
}

/**
 * A repository page with its front matter, body and sidebar place; `null` (skipped) when the front matter is
 * invalid or the slug unsafe.
 *
 * **Design:** pure; front matter validated with Zod.
 */
function parsePage(file: string, text: string, places: ReadonlyMap<string, { readonly section: string; readonly order: number }>, unlistedOrder: number): RepoPage | null {
	const groups = FRONT_MATTER_PATTERN.exec(text)?.groups;
	const parsed = FrontMatterSchema.safeParse(parseYaml(groups?.yaml ?? ""));
	if (!parsed.success) {
		return null;
	}
	const collection = collectionOf(file);
	const slug = slugOf(file, collection);
	if (!isSafeSlug(slug, collection)) {
		return null;
	}
	const place = places.get(slug);
	const section = collection === "blog" ? null : (place?.section ?? DEFAULT_SECTION);
	const order = collection === "blog" ? null : (place?.order ?? unlistedOrder);
	return {
		file,
		collection,
		slug,
		frontMatter: parsed.data,
		// `join` reads a missing group as "" (the body group always matches once front matter parsed).
		body: [groups?.body].join(""),
		section,
		order,
		contentHash: createHash("sha256")
			.update(JSON.stringify([text, section, order]))
			.digest("hex"),
	};
}

/**
 * The repository's pages (only the given slugs when `only` is not empty), sorted as the repository lists them;
 * unreadable ones are listed as skipped. Unlisted guides are ordered after every listed one.
 *
 * **How to use:** `const { pages, skipped } = await readRepoPages(repository, [])`.
 * **Where to use:** the import and the mirror.
 * **Design:** one reader for both directions of writing (DRY); pure over the injected repository port (DIP).
 */
export async function readRepoPages(repository: ImportRepository, only: readonly string[]): Promise<RepoPages> {
	const places = navigationPlaces(await repository.read("docs/meta.json"));
	const files = await repository.listMarkdown();
	const pages: RepoPage[] = [];
	const skipped: string[] = [];
	for (const [index, file] of files.entries()) {
		const page = parsePage(file, await repository.read(file), places, places.size + index + 1);
		if (page === null) {
			skipped.push(file);
		} else if (only.length === 0 || only.includes(page.slug)) {
			pages.push(page);
		}
	}
	return { pages, skipped };
}

/**
 * The folder a docs slug sits in (`technical/api` for `technical/api/rest`); null at the top.
 *
 * **How to use:** `folderOf("technical/api/rest")` → `"technical/api"`.
 * **Where to use:** building the folder tree; tests.
 * **Design:** pure.
 */
export function folderOf(slug: string): string | null {
	const end = slug.lastIndexOf(SLUG_SEPARATOR);
	return end === -1 ? null : slug.slice(0, end);
}

/**
 * A slug's own last part: what a docs row's Slug holds, because its folders give the rest.
 *
 * **How to use:** `ownSlugOf("technical/api")` → `"api"`.
 * **Where to use:** the import and the mirror.
 * **Design:** pure.
 */
export function ownSlugOf(slug: string): string {
	return slug.slice(slug.lastIndexOf(SLUG_SEPARATOR) + 1);
}

/**
 * Every folder the pages need, each after the folders above it.
 *
 * **How to use:** `foldersFor(guides.map((page) => page.slug))`.
 * **Where to use:** the import, before creating pages; tests.
 * **Design:** pure; sorted by depth so parents always exist first.
 */
export function foldersFor(slugs: readonly string[]): readonly string[] {
	const folders = new Set<string>();
	for (const slug of slugs) {
		for (let folder = folderOf(slug); folder !== null; folder = folderOf(folder)) {
			folders.add(folder);
		}
	}
	const depth = (folder: string): number => folder.split(SLUG_SEPARATOR).length;
	return [...folders].sort((left, right) => depth(left) - depth(right) || left.localeCompare(right));
}

/**
 * The import state's key for a folder: its repository directory, which no Markdown file can be.
 *
 * **Design:** pure; keys never collide with page keys.
 */
function folderKey(folder: string): string {
	return `${DOCS_FOLDER_PREFIX}${folder}/`;
}

/**
 * A page's Notion properties from its front matter and place.
 *
 * **How to use:** `pagePropertiesOf(page, folderId)`.
 * **Where to use:** creating (import, mirror) and updating (mirror) a page.
 * **Design:** pure mapping; a docs page's Slug is only its own part.
 */
export function pagePropertiesOf(page: RepoPage, folderId: string | null | undefined): PageProperties {
	const { frontMatter } = page;
	return {
		title: frontMatter.title,
		slug: page.collection === "blog" ? page.slug : ownSlugOf(page.slug),
		description: frontMatter.description ?? null,
		author: frontMatter.author ?? null,
		section: page.section,
		order: page.order,
		tags: frontMatter.tags,
		category: frontMatter.category ?? null,
		date: isoDate(frontMatter.date),
		lastUpdated: isoDate(frontMatter.lastUpdated),
		tree: page.collection === "blog" ? null : { kind: "page", parentId: folderId },
	};
}

/**
 * A folder row's Notion properties.
 *
 * **How to use:** `folderProperties("technical/api", parentId)`.
 * **Where to use:** creating a folder row (import, mirror).
 * **Design:** pure mapping; folders carry only a title, slug and parent.
 */
export function folderProperties(folder: string, parentId: string | null | undefined): PageProperties {
	return {
		title: ownSlugOf(folder),
		slug: ownSlugOf(folder),
		description: null,
		author: null,
		section: null,
		order: null,
		tags: [],
		category: null,
		date: null,
		lastUpdated: null,
		tree: { kind: "folder", parentId },
	};
}

/**
 * Uploads a repository image to Notion and returns the upload's id, for a block or a page cover. Null when Notion
 * does not take the file's type.
 *
 * **Design:** one upload path for covers and inline images (DRY).
 */
async function uploadRepositoryImage(writer: NotionWriter, repository: Pick<ImportRepository, "readBytes">, file: string): Promise<string | null> {
	const contentType = IMAGE_CONTENT_TYPES[path.extname(file).toLowerCase()];
	if (contentType === undefined) {
		return null;
	}
	return writer.uploadImage(path.basename(file), await repository.readBytes(file), contentType);
}

/**
 * A Notion page's web address.
 *
 * **Design:** pure.
 */
function notionUrl(pageId: string): string {
	return `${NOTION_PAGE_URL}${pageId.replaceAll("-", "")}`;
}

/**
 * The repository file a link points at, from the page it is on (a `/docs/…` or `/blog/…` route, or a relative `.md`).
 *
 * **How to use:** `linkedFile("docs/a/b.md", "../c.md#x")` → `"docs/c.md"`.
 * **Where to use:** link mapping during the import; tests.
 * **Design:** pure.
 */
export function linkedFile(fromFile: string, url: string): string | null {
	const [target = ""] = url.split("#");
	if (target.startsWith(DOCS_ROUTE_PREFIX)) {
		return `docs/${target.slice(DOCS_ROUTE_PREFIX.length)}${MARKDOWN_EXTENSION}`;
	}
	if (target.startsWith(BLOG_ROUTE_PREFIX)) {
		return `docs/blog/${target.slice(BLOG_ROUTE_PREFIX.length)}${MARKDOWN_EXTENSION}`;
	}
	return target.endsWith(MARKDOWN_EXTENSION) ? path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), target)) : null;
}

/**
 * Where a link goes in Notion: another page in Notion, or the same web address.
 *
 * **Design:** a closure over the page and the known pages, injected into the converter (DIP).
 */
function linkTargetFor(page: RepoPage, pages: Readonly<Record<string, string>>): (url: string) => string | null {
	return (url: string): string | null => {
		if (url.startsWith(HTTPS_PREFIX)) {
			return url;
		}
		const file = linkedFile(page.file, url);
		const pageId = file === null ? undefined : pages[file];
		return pageId === undefined ? null : notionUrl(pageId);
	};
}

/**
 * The repository file an image path means.
 *
 * **Design:** pure; leading `./`, `../` and `/` are dropped (images live under `docs/`).
 */
function imageFile(url: string): string {
	return `docs/${url.replace(/^(?:\.{1,2}\/)+/u, "").replace(/^\//u, "")}`;
}

/**
 * The page's cover as Notion takes it: a web address as it is, a repository image (the docs' own covers,
 * `docs/images/covers/`) uploaded. One Notion does not take is added to `reviews`, to set by hand.
 *
 * **How to use:** `const cover = await notionCoverOf(writer, repository, page, reviews)`.
 * **Where to use:** creating (import, mirror) and updating (mirror) a page.
 * **Design:** never fails the page over a cover; it is listed for review instead.
 */
export async function notionCoverOf(writer: NotionWriter, repository: Pick<ImportRepository, "readBytes">, page: RepoPage, reviews: string[]): Promise<object | null> {
	const { coverImage } = page.frontMatter;
	if (coverImage === undefined) {
		return null;
	}
	if (coverImage.startsWith(HTTPS_PREFIX)) {
		return { type: "external", external: { url: coverImage } };
	}
	const uploadId = await uploadRepositoryImage(writer, repository, imageFile(coverImage));
	if (uploadId === null) {
		reviews.push(`${page.file}: the cover ${coverImage} is not an image Notion takes; add it to the page by hand.`);
		return null;
	}
	return { type: "file_upload", file_upload: { id: uploadId } };
}

/**
 * Uploads the repository images blocks use. One Notion does not take is dropped and added to `reviews`.
 *
 * **Design:** recursive over nested blocks; reports rather than fails.
 */
async function withUploads(
	writer: NotionWriter,
	repository: Pick<ImportRepository, "readBytes">,
	page: RepoPage,
	blocks: readonly NotionBlockInput[],
	reviews: string[],
): Promise<readonly NotionBlockInput[]> {
	const uploaded: NotionBlockInput[] = [];
	for (const block of blocks) {
		const children = await withUploads(writer, repository, page, block.children, reviews);
		if (block.localImage === undefined) {
			uploaded.push({ ...block, children });
			continue;
		}
		const uploadId = await uploadRepositoryImage(writer, repository, imageFile(block.localImage));
		if (uploadId === null) {
			reviews.push(`${page.file}: ${block.localImage} is not an image Notion takes; add it by hand.`);
			continue;
		}
		uploaded.push({ type: "image", content: { ...block.content, type: "file_upload", file_upload: { id: uploadId } }, children: [] });
	}
	return uploaded;
}

/**
 * A page's body as Notion blocks, with links to other repository pages pointed at their Notion pages and local
 * images uploaded. What the converter could not carry over is added to `reviews`.
 *
 * **How to use:** `await writer.append(pageId, await notionBodyOf(writer, repository, page, pageIds, reviews))`.
 * **Where to use:** filling (import) and replacing (mirror) a page's body.
 * **Design:** one conversion path for both directions of writing (DRY).
 */
export function notionBodyOf(
	writer: NotionWriter,
	repository: Pick<ImportRepository, "readBytes">,
	page: RepoPage,
	pageIds: Readonly<Record<string, string>>,
	reviews: string[],
): Promise<readonly NotionBlockInput[]> {
	const { blocks, reviews: converterReviews } = markdownToNotion(page.body, { linkTarget: linkTargetFor(page, pageIds) });
	reviews.push(...converterReviews.map((review) => `${page.file}: ${review}`));
	return withUploads(writer, repository, page, blocks, reviews);
}

/**
 * One import run: create folders, then pages, then fill each page, saving progress after every step.
 *
 * **Design:** Method Object with resumable state; collaborators injected (DIP).
 */
class Import {
	private readonly _writer: NotionWriter;
	private readonly _repository: ImportRepository;
	private readonly _targets: ImportTargets;
	private readonly _options: ImportOptions;
	private readonly _state: { pages: Record<string, string>; filled: string[] };
	private readonly _reviews: string[] = [];
	private readonly _skipped: string[] = [];
	private _created = 0;
	private _filledNow = 0;

	/**
	 * @param writer the Notion writer
	 * @param repository the repository reader
	 * @param targets the Published data sources
	 * @param state the progress so far (copied, never mutated)
	 * @param options pilot slugs, progress saver and output
	 *
	 * **Design:** constructor injection.
	 */
	public constructor(writer: NotionWriter, repository: ImportRepository, targets: ImportTargets, state: ImportState, options: ImportOptions) {
		this._writer = writer;
		this._repository = repository;
		this._targets = targets;
		this._options = options;
		this._state = { pages: { ...state.pages }, filled: [...state.filled] };
	}

	/**
	 * Runs the import in its three passes (pages must all exist before links between them can be filled in).
	 *
	 * **Design:** create-then-fill, so every link has a target.
	 */
	public async run(): Promise<ImportOutcome> {
		const pages = await this.readPages();
		const guides = pages.filter((page) => page.collection === "docs");
		const folders = foldersFor(guides.map((page) => page.slug));
		const toCreate = [...folders.map(folderKey), ...guides.map((page) => page.file)].filter((key) => this._state.pages[key] === undefined);
		if (toCreate.length > 0) {
			await this._writer.ensureDocsTree(this._targets.docs);
		}
		const blogToCreate = pages.some((page) => page.collection === "blog" && this._state.pages[page.file] === undefined);
		if (toCreate.length > 0 || blogToCreate) {
			for (const dataSourceId of [this._targets.docs, this._targets.blog]) {
				await this._writer.ensureLastUpdated(dataSourceId);
			}
		}
		for (const folder of folders) {
			await this.createFolder(folder);
		}
		for (const page of pages) {
			await this.create(page);
		}
		for (const page of pages) {
			await this.fill(page);
		}
		return { created: this._created, filled: this._filledNow, skipped: this._skipped, reviews: this._reviews };
	}

	/**
	 * The repository's pages (only the pilot slugs when given); unreadable ones are recorded as skipped.
	 *
	 * **Design:** delegates to the shared reader.
	 */
	private async readPages(): Promise<readonly RepoPage[]> {
		const { pages, skipped } = await readRepoPages(this._repository, this._options.only);
		this._skipped.push(...skipped);
		return pages;
	}

	/**
	 * The folder row a folder already has (folders are created parents first), or null at the top.
	 *
	 * **Design:** reads the progress state only.
	 */
	private folderId(folder: string | null): string | null | undefined {
		return folder === null ? null : this._state.pages[folderKey(folder)];
	}

	/**
	 * Creates a folder row unless it exists, then saves progress.
	 *
	 * **Design:** idempotent step; progress saved straight after.
	 */
	private async createFolder(folder: string): Promise<void> {
		const key = folderKey(folder);
		if (this._state.pages[key] !== undefined) {
			return;
		}
		this._state.pages[key] = await this._writer.createPage(this._targets.docs, folderProperties(folder, this.folderId(folderOf(folder))), null);
		this._created += 1;
		await this._options.saveState(this._state);
		this._options.say(`Created folder ${folder}`);
	}

	/**
	 * Creates a page (empty, with its properties and cover) unless it exists, then saves progress.
	 *
	 * **Design:** idempotent step; progress saved straight after.
	 */
	private async create(page: RepoPage): Promise<void> {
		if (this._state.pages[page.file] !== undefined) {
			return;
		}
		const target = page.collection === "blog" ? this._targets.blog : this._targets.docs;
		const folderId = page.collection === "blog" ? null : this.folderId(folderOf(page.slug));
		this._state.pages[page.file] = await this._writer.createPage(
			target,
			pagePropertiesOf(page, folderId),
			await notionCoverOf(this._writer, this._repository, page, this._reviews),
		);
		this._created += 1;
		await this._options.saveState(this._state);
		this._options.say(`Created ${filePathFor(page.slug, page.collection)}`);
	}

	/**
	 * Writes a created page's body unless it is already filled, then saves progress.
	 *
	 * **Design:** idempotent step; conversion reviews are collected per file.
	 */
	private async fill(page: RepoPage): Promise<void> {
		const pageId = this._state.pages[page.file];
		if (pageId === undefined || this._state.filled.includes(page.file)) {
			return;
		}
		await this._writer.append(pageId, await notionBodyOf(this._writer, this._repository, page, this._state.pages, this._reviews));
		this._state.filled.push(page.file);
		this._filledNow += 1;
		await this._options.saveState(this._state);
		this._options.say(`Filled ${page.file}`);
	}
}

/**
 * Imports the repository's pages. Safe to run again: what is done stays done.
 *
 * **How to use:** `await importRepoDocs(writer, repository, targets, state, { only, saveState, say })`.
 * **Where to use:** the import command.
 * **Design:** Facade over the {@link Import} method object.
 */
export function importRepoDocs(
	writer: NotionWriter,
	repository: ImportRepository,
	targets: ImportTargets,
	state: ImportState,
	options: ImportOptions,
): Promise<ImportOutcome> {
	return new Import(writer, repository, targets, state, options).run();
}

/** Nothing imported yet: where an import starts from, and where `clearImportTargets` leaves it. */
export const EMPTY_IMPORT_STATE: ImportState = { pages: {}, filled: [] };

/**
 * Empties both Published databases for an import from scratch (`pnpm docs:import --fresh`): every page in them goes
 * to Notion's trash, including any a writer made there, and the saved progress is cleared to match. Only the import
 * targets are touched; the Drafts databases are not.
 *
 * **How to use:** `const state = await clearImportTargets(writer, targets, { saveState, say })`.
 * **Where to use:** `import --fresh` and `drop` only.
 * **Design:** restorable (Notion's trash), never a hard delete; progress cleared in the same step.
 */
export async function clearImportTargets(writer: NotionWriter, targets: ImportTargets, options: Pick<ImportOptions, "saveState" | "say">): Promise<ImportState> {
	const databases: readonly { readonly name: string; readonly dataSourceId: string }[] = [
		{ name: "docs", dataSourceId: targets.docs },
		{ name: "blog", dataSourceId: targets.blog },
	];
	for (const { name, dataSourceId } of databases) {
		const trashed = await writer.trashAllPages(dataSourceId);
		options.say(`Moved ${String(trashed)} ${name} pages to Notion's trash (restorable for 30 days)`);
	}
	await options.saveState(EMPTY_IMPORT_STATE);
	return EMPTY_IMPORT_STATE;
}
