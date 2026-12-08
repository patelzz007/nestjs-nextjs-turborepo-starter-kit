import { isStringPrimitive } from "@workspace/shared";
import { z } from "zod";

import type { NotionClient } from "../notion-client.ts";
import type { NotionPage } from "../notion-schemas.ts";
import { FOLDER_KIND, NOTION_PROPERTIES, PAGE_KIND, PUBLISHED_STATUS } from "../notion-source.ts";
import type { TreeRowKind } from "../notion-tree.ts";
import type { NotionBlockInput } from "./markdown-to-notion.ts";

/**
 * Everything that writes to Notion: the setup, the import and the Git → Notion mirror (`pnpm docs:sync`, ADR 104),
 * with the write token. The Notion → Git pull only reads: this file is the only place a page is created or changed.
 */

/** Notion's limit on children in one request. */
const APPEND_BATCH_SIZE = 100;

const CreatedSchema = z.object({ id: z.string() });
const CreatedDatabaseSchema = z.object({ id: z.string(), data_sources: z.array(z.object({ id: z.string() })) });
const AppendedSchema = z.object({ results: z.array(z.object({ id: z.string() })) });
const FileUploadSchema = z.object({ id: z.string() });
const EditedPageSchema = z.object({ last_edited_time: z.iso.datetime({ offset: true }) });
const DataSourceSchema = z.object({
	parent: z.object({ database_id: z.string() }),
	properties: z.record(z.string(), z.object({ id: z.string(), type: z.string() })),
});
const DatabaseSchema = z.object({ parent: z.object({ page_id: z.string().optional() }), data_sources: z.array(z.object({ id: z.string() })) });
const ChildrenSchema = z.object({
	results: z.array(
		z.object({
			id: z.string(),
			type: z.string(),
			child_database: z.object({ title: z.string() }).optional(),
			paragraph: z.object({ rich_text: z.array(z.object({ plain_text: z.string() })) }).optional(),
		}),
	),
	has_more: z.boolean(),
	next_cursor: z.string().nullable(),
});

/** The relation Notion shows as sub-items: a docs row's folder, and its partner listing what a folder holds. */
export const SUB_ITEMS_PROPERTY = "Sub-items";

const DRAFT_STATUS = "Draft";
const IN_REVIEW_STATUS = "In Review";
const ARCHIVED_STATUS = "Archived";

/**
 * A select property's schema with these options.
 *
 * **Design:** small schema factory.
 */
function selectProperty(names: readonly string[]): object {
	return { type: "select", select: { options: names.map((name) => ({ name })) } };
}

const TEXT_PROPERTY = { type: "rich_text", rich_text: {} };
const LAST_UPDATED_PROPERTY = { type: "date", date: {} };

/**
 * The properties every docs database has (plan §3). The title property is named Title so the source can read it.
 *
 * **Design:** one schema for all four databases; only the statuses differ.
 */
function databaseProperties(statuses: readonly string[]): object {
	return {
		[NOTION_PROPERTIES.title]: { type: "title", title: {} },
		[NOTION_PROPERTIES.slug]: TEXT_PROPERTY,
		[NOTION_PROPERTIES.description]: TEXT_PROPERTY,
		[NOTION_PROPERTIES.author]: TEXT_PROPERTY,
		[NOTION_PROPERTIES.section]: { type: "select", select: { options: [] } },
		[NOTION_PROPERTIES.order]: { type: "number", number: { format: "number" } },
		[NOTION_PROPERTIES.tags]: { type: "multi_select", multi_select: { options: [] } },
		[NOTION_PROPERTIES.category]: { type: "select", select: { options: [] } },
		[NOTION_PROPERTIES.date]: { type: "date", date: {} },
		[NOTION_PROPERTIES.lastUpdated]: LAST_UPDATED_PROPERTY,
		[NOTION_PROPERTIES.status]: selectProperty(statuses),
	};
}

export interface DocsDatabases {
	readonly docsPublished: string;
	readonly blogPublished: string;
	readonly docsDrafts: string;
	readonly blogDrafts: string;
}

/** Where a docs row sits in the folder tree. The blog has no tree. */
export interface TreePosition {
	readonly kind: TreeRowKind;
	/** The folder it is in; null (or not known) at the top. */
	readonly parentId: string | null | undefined;
}

/** What one page's properties hold. Nulls are left out. */
export interface PageProperties {
	readonly title: string;
	/** For a docs row, only its own part of the address. */
	readonly slug: string;
	readonly description: string | null;
	readonly author: string | null;
	readonly section: string | null;
	readonly order: number | null;
	readonly tags: readonly string[];
	readonly category: string | null;
	/** First published and last meaningfully updated, as ISO dates (`2026-11-12`). */
	readonly date: string | null;
	readonly lastUpdated: string | null;
	readonly tree: TreePosition | null;
}

/** A view of a database: the table, list or gallery a person sees. */
export interface ViewSpec {
	readonly dataSourceId: string;
	readonly name: string;
	readonly type: "table" | "list" | "gallery";
	readonly configuration: object | null;
	readonly sorts: readonly object[];
}

/** One top-level block of a page, as the layout needs to know it. */
export interface PageChild {
	readonly id: string;
	readonly type: string;
	/** A database block's title; null for any other block. */
	readonly databaseTitle: string | null;
	/** An empty paragraph: the blank line Notion starts a page with, not anything a person wrote. */
	readonly blank: boolean;
}

/**
 * A text property value.
 *
 * **Design:** small value factory.
 */
function richText(content: string): object {
	return { rich_text: [{ type: "text", text: { content } }] };
}

/**
 * Commas are not allowed in a select option.
 *
 * **Design:** pure; replaced, not dropped, so the words stay readable.
 */
function optionName(name: string): string {
	return name.replaceAll(",", " ");
}

/**
 * A docs row's Kind and Parent values; none for the blog.
 *
 * **Design:** pure mapping.
 */
function treePropertiesOf(tree: TreePosition | null): object {
	if (tree === null) {
		return {};
	}
	return {
		[NOTION_PROPERTIES.kind]: { select: { name: tree.kind === "folder" ? FOLDER_KIND : PAGE_KIND } },
		[NOTION_PROPERTIES.parent]: { relation: [tree.parentId].filter(isStringPrimitive).map((id) => ({ id })) },
	};
}

/**
 * A page's property values as the API takes them; nulls left out.
 *
 * **Design:** pure mapping.
 */
function propertiesOf(page: PageProperties): object {
	return {
		[NOTION_PROPERTIES.title]: { title: [{ type: "text", text: { content: page.title } }] },
		[NOTION_PROPERTIES.slug]: richText(page.slug),
		...treePropertiesOf(page.tree),
		// A folder is not published or archived: it only gives the pages in it their addresses.
		...(page.tree?.kind === "folder" ? {} : { [NOTION_PROPERTIES.status]: { select: { name: PUBLISHED_STATUS } } }),
		[NOTION_PROPERTIES.tags]: { multi_select: page.tags.map((tag) => ({ name: optionName(tag) })) },
		...(page.description === null ? {} : { [NOTION_PROPERTIES.description]: richText(page.description) }),
		...(page.author === null ? {} : { [NOTION_PROPERTIES.author]: richText(page.author) }),
		...(page.section === null ? {} : { [NOTION_PROPERTIES.section]: { select: { name: optionName(page.section) } } }),
		...(page.order === null ? {} : { [NOTION_PROPERTIES.order]: { number: page.order } }),
		...(page.category === null ? {} : { [NOTION_PROPERTIES.category]: { select: { name: optionName(page.category) } } }),
		...(page.date === null ? {} : { [NOTION_PROPERTIES.date]: { date: { start: page.date } } }),
		...(page.lastUpdated === null ? {} : { [NOTION_PROPERTIES.lastUpdated]: { date: { start: page.lastUpdated } } }),
	};
}

/**
 * A view as the API takes it, wherever it is placed.
 *
 * **Design:** shared by database and linked views (DRY).
 */
function viewBody(view: ViewSpec): object {
	return {
		data_source_id: view.dataSourceId,
		name: view.name,
		type: view.type,
		...(view.configuration === null ? {} : { configuration: view.configuration }),
		...(view.sorts.length === 0 ? {} : { sorts: [...view.sorts] }),
	};
}

/**
 * A block as the API takes it: its children are sent separately, so nesting can be any depth.
 *
 * **Design:** pure mapping.
 */
function requestBlock(block: NotionBlockInput): object {
	return { object: "block", type: block.type, [block.type]: block.content };
}

/**
 * Table rows must arrive with their table, because the API refuses a table with no rows, but at most a batch of
 * them: Notion refuses more than 100 in one request. `append` adds the rest to the table afterwards.
 *
 * **Design:** pure; the one exception to "children separately".
 */
function requestBlockWithRows(block: NotionBlockInput): object {
	if (block.type !== "table") {
		return requestBlock(block);
	}
	return { object: "block", type: "table", table: { ...block.content, children: block.children.slice(0, APPEND_BATCH_SIZE).map(requestBlock) } };
}

/**
 * The children `append` still has to add under a block it just created: a table's rows past the first batch.
 *
 * **Design:** pure; pairs with {@link requestBlockWithRows}.
 */
function childrenLeftFor(block: NotionBlockInput): readonly NotionBlockInput[] {
	return block.type === "table" ? block.children.slice(APPEND_BATCH_SIZE) : block.children;
}

/**
 * Everything the setup and import write to Notion: databases, the folder tree, pages, blocks, views and uploads.
 *
 * **How to use:** `new NotionWriter(new NotionClient(writeToken, LIVE_NOTION_ENVIRONMENT))`.
 * **Where to use:** the one-time setup and import only; the sync never writes to Notion.
 * **Design:** Gateway over the write endpoints, on the shared client (pacing, retries, validation); every method
 * that can be run twice is safe to run twice.
 */
export class NotionWriter {
	private readonly _client: NotionClient;

	/**
	 * @param client a client holding the write token
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** constructor injection.
	 */
	public constructor(client: NotionClient) {
		this._client = client;
	}

	/**
	 * The four databases of plan §3, under one parent page, with Docs Published's folder tree. Answers each one's data
	 * source id.
	 *
	 * **How to use:** `await writer.createDatabases(parentPageId)`.
	 * **Where to use:** `setup`.
	 * **Design:** one schema, two status sets.
	 */
	public async createDatabases(parentPageId: string): Promise<DocsDatabases> {
		const published = [PUBLISHED_STATUS, ARCHIVED_STATUS];
		const drafts = [DRAFT_STATUS, IN_REVIEW_STATUS];
		const databases = {
			docsPublished: await this.createDatabase(parentPageId, "Docs Published", published),
			docsDrafts: await this.createDatabase(parentPageId, "Docs Drafts", drafts),
			blogPublished: await this.createDatabase(parentPageId, "Blog Published", published),
			blogDrafts: await this.createDatabase(parentPageId, "Blog Drafts", drafts),
		};
		await this.ensureDocsTree(databases.docsPublished);
		return databases;
	}

	/**
	 * Gives a docs database its folder tree, if it has none yet: Kind (Page or Folder) and Parent, a relation to the
	 * same database whose partner, Sub-items, is what Notion nests rows by. Safe to run again. Answers Parent's id.
	 *
	 * **How to use:** `const parentPropertyId = await writer.ensureDocsTree(docsDataSourceId)`.
	 * **Where to use:** setup, layout and the import.
	 * **Design:** idempotent; adds only what is missing.
	 */
	public async ensureDocsTree(dataSourceId: string): Promise<string> {
		const existing = await this.dataSource(dataSourceId);
		const missing = {
			...(existing.properties[NOTION_PROPERTIES.kind] === undefined ? { [NOTION_PROPERTIES.kind]: selectProperty([PAGE_KIND, FOLDER_KIND]) } : {}),
			...(existing.properties[NOTION_PROPERTIES.parent] === undefined
				? {
						[NOTION_PROPERTIES.parent]: {
							type: "relation",
							relation: { data_source_id: dataSourceId, type: "dual_property", dual_property: { synced_property_name: SUB_ITEMS_PROPERTY } },
						},
					}
				: {}),
		};
		const properties = Object.keys(missing).length === 0 ? existing.properties : (await this.updateDataSource(dataSourceId, missing)).properties;
		const parent = properties[NOTION_PROPERTIES.parent];
		if (parent?.type !== "relation") {
			throw new Error(`The docs database's ${NOTION_PROPERTIES.parent} property is not a relation; rename it so setup can add the folder tree.`);
		}
		return parent.id;
	}

	/**
	 * Gives a database made before it existed its Last updated date. Safe to run again.
	 *
	 * **How to use:** `await writer.ensureLastUpdated(dataSourceId)`.
	 * **Where to use:** the import, before creating pages.
	 * **Design:** idempotent schema migration.
	 */
	public async ensureLastUpdated(dataSourceId: string): Promise<void> {
		const existing = await this.dataSource(dataSourceId);
		if (existing.properties[NOTION_PROPERTIES.lastUpdated] === undefined) {
			await this.updateDataSource(dataSourceId, { [NOTION_PROPERTIES.lastUpdated]: LAST_UPDATED_PROPERTY });
		}
	}

	/**
	 * The database a data source belongs to, and the page that database sits on (null when it is not on a page).
	 *
	 * **How to use:** `const { databaseId, pageId } = await writer.databaseOf(dataSourceId)`.
	 * **Where to use:** the home layout.
	 * **Design:** read-only lookup.
	 */
	public async databaseOf(dataSourceId: string): Promise<{ readonly databaseId: string; readonly pageId: string | null }> {
		const { parent } = await this.dataSource(dataSourceId);
		const database = await this._client.request({ method: "GET", path: `/databases/${parent.database_id}` }, DatabaseSchema);
		return { databaseId: parent.database_id, pageId: database.parent.page_id ?? null };
	}

	/**
	 * Whether a database block is a database itself, rather than a linked view of one shown on a page: the data
	 * source of an original belongs to it, a linked view's to another database.
	 *
	 * **How to use:** `await writer.isOriginalDatabase(block.id)`.
	 * **Where to use:** the home layout, so it never trashes a real database.
	 * **Design:** read-only lookup.
	 */
	public async isOriginalDatabase(databaseId: string): Promise<boolean> {
		const database = await this._client.request({ method: "GET", path: `/databases/${databaseId}` }, DatabaseSchema);
		const [source] = database.data_sources;
		return source !== undefined && (await this.dataSource(source.id)).parent.database_id === databaseId;
	}

	/**
	 * A page's top-level blocks, in order.
	 *
	 * **How to use:** `await writer.pageChildren(pageId)`.
	 * **Where to use:** the home layout.
	 * **Design:** follows every cursor (encoded, as the client does).
	 */
	public async pageChildren(pageId: string): Promise<readonly PageChild[]> {
		const children: PageChild[] = [];
		let cursor: string | null = null;
		do {
			const query = cursor === null ? "" : `&start_cursor=${encodeURIComponent(cursor)}`;
			const listed: z.output<typeof ChildrenSchema> = await this._client.request(
				{ method: "GET", path: `/blocks/${pageId}/children?page_size=${String(APPEND_BATCH_SIZE)}${query}` },
				ChildrenSchema,
			);
			children.push(
				...listed.results.map((child): PageChild => ({
					id: child.id,
					type: child.type,
					databaseTitle: child.child_database?.title ?? null,
					blank: child.paragraph?.rich_text.every((part) => part.plain_text.trim().length === 0) === true,
				})),
			);
			cursor = listed.has_more ? listed.next_cursor : null;
		} while (cursor !== null);
		return children;
	}

	/**
	 * Moves a block, or a linked view's block, to the trash.
	 *
	 * **How to use:** `await writer.trashBlock(blockId)`.
	 * **Where to use:** the home layout with `--replace`.
	 * **Design:** restorable, never a hard delete.
	 */
	public async trashBlock(blockId: string): Promise<void> {
		await this._client.request({ method: "PATCH", path: `/blocks/${blockId}`, body: { in_trash: true } }, CreatedSchema);
	}

	/**
	 * Puts blocks, already in the API's shape, at the top of a page. Answers their ids, in order.
	 *
	 * **How to use:** `const ids = await writer.prependBlocks(pageId, page.blocks)`.
	 * **Where to use:** the home layout.
	 * **Design:** one request; ids returned so views can follow given blocks.
	 */
	public async prependBlocks(pageId: string, blocks: readonly object[]): Promise<readonly string[]> {
		const appended = await this._client.request(
			{ method: "PATCH", path: `/blocks/${pageId}/children`, body: { position: { type: "start" }, children: [...blocks] } },
			AppendedSchema,
		);
		return appended.results.map((block) => block.id);
	}

	/**
	 * Gives a page an emoji icon and a cover uploaded with `uploadImage`.
	 *
	 * **How to use:** `await writer.decoratePage(pageId, "📚", uploadId)`.
	 * **Where to use:** the home layout.
	 * **Design:** one PATCH.
	 */
	public async decoratePage(pageId: string, emoji: string, coverUploadId: string): Promise<void> {
		await this._client.request(
			{ method: "PATCH", path: `/pages/${pageId}`, body: { icon: { type: "emoji", emoji }, cover: { type: "file_upload", file_upload: { id: coverUploadId } } } },
			CreatedSchema,
		);
	}

	/**
	 * Adds a view to a database itself, as a tab beside its others.
	 *
	 * **How to use:** `await writer.createDatabaseView(databaseId, folderTreeView(…))`.
	 * **Where to use:** the home layout.
	 * **Design:** shares the view body with linked views.
	 */
	public async createDatabaseView(databaseId: string, view: ViewSpec): Promise<void> {
		await this._client.request({ method: "POST", path: "/views", body: { database_id: databaseId, ...viewBody(view) } }, CreatedSchema);
	}

	/**
	 * Shows a database on a page, through a view of its own, right after a given block.
	 *
	 * **How to use:** `await writer.createLinkedView(pageId, anchorBlockId, view)`.
	 * **Where to use:** the home layout.
	 * **Design:** shares the view body with database views.
	 */
	public async createLinkedView(pageId: string, afterBlockId: string, view: ViewSpec): Promise<void> {
		await this._client.request(
			{
				method: "POST",
				path: "/views",
				body: { create_database: { parent: { type: "page_id", page_id: pageId }, position: { type: "after_block", block_id: afterBlockId } }, ...viewBody(view) },
			},
			CreatedSchema,
		);
	}

	/**
	 * Creates an empty page with its properties (and cover) in a data source. Answers its id.
	 *
	 * **How to use:** `const id = await writer.createPage(dataSourceId, properties, cover)`.
	 * **Where to use:** the import.
	 * **Design:** creation only; bodies are appended later, so links between pages can resolve.
	 */
	public async createPage(dataSourceId: string, page: PageProperties, cover: object | null): Promise<string> {
		const created = await this._client.request(
			{
				method: "POST",
				path: "/pages",
				body: { parent: { type: "data_source_id", data_source_id: dataSourceId }, properties: propertiesOf(page), ...(cover === null ? {} : { cover }) },
			},
			CreatedSchema,
		);
		return created.id;
	}

	/**
	 * Every row of a data source, with its properties and when it was last edited.
	 *
	 * **How to use:** `const rows = await writer.listPages(dataSourceId)`.
	 * **Where to use:** the mirror, to find each repository page's Notion page and check nobody edited it.
	 * **Design:** a complete list or an error (the client refuses a list Notion cut short).
	 */
	public listPages(dataSourceId: string): Promise<readonly NotionPage[]> {
		return this._client.queryAll(dataSourceId, null);
	}

	/**
	 * When a page was last edited, in epoch ms (Notion keeps it to the minute).
	 *
	 * **How to use:** `const editedAt = await writer.editedAt(pageId)`.
	 * **Where to use:** the mirror, straight after it writes a page.
	 * **Design:** validated read.
	 */
	public async editedAt(pageId: string): Promise<number> {
		const page = await this._client.request({ method: "GET", path: `/pages/${pageId}` }, EditedPageSchema);
		return Date.parse(page.last_edited_time);
	}

	/**
	 * Sets an existing page's properties (and its cover, when given).
	 *
	 * **How to use:** `await writer.updatePage(pageId, properties, cover)`.
	 * **Where to use:** the mirror.
	 * **Design:** one PATCH, the same property mapping as `createPage`.
	 */
	public async updatePage(pageId: string, page: PageProperties, cover: object | null): Promise<void> {
		await this._client.request({ method: "PATCH", path: `/pages/${pageId}`, body: { properties: propertiesOf(page), ...(cover === null ? {} : { cover }) } }, CreatedSchema);
	}

	/**
	 * Replaces a page's body: every block it has goes to Notion's trash, then the new blocks are appended.
	 *
	 * **How to use:** `await writer.replaceBody(pageId, blocks)`.
	 * **Where to use:** the mirror.
	 * **Design:** restorable (trash, never a hard delete); reuses `pageChildren`, `trashBlock` and `append`.
	 */
	public async replaceBody(pageId: string, blocks: readonly NotionBlockInput[]): Promise<void> {
		for (const child of await this.pageChildren(pageId)) {
			await this.trashBlock(child.id);
		}
		await this.append(pageId, blocks);
	}

	/**
	 * Moves one page to Notion's trash, where it can be restored for 30 days.
	 *
	 * **How to use:** `await writer.trashPage(pageId)`.
	 * **Where to use:** the mirror, for a page whose file was deleted.
	 * **Design:** restorable, never a hard delete.
	 */
	public async trashPage(pageId: string): Promise<void> {
		await this._client.request({ method: "PATCH", path: `/pages/${pageId}`, body: { in_trash: true } }, CreatedSchema);
	}

	/**
	 * Moves every page of a data source to Notion's trash, where it can be restored for 30 days. Answers how many.
	 *
	 * **How to use:** `await writer.trashAllPages(dataSourceId)`.
	 * **Where to use:** `clearImportTargets` only.
	 * **Design:** restorable, never a hard delete.
	 */
	public async trashAllPages(dataSourceId: string): Promise<number> {
		const pages = await this._client.queryAll(dataSourceId, null);
		for (const page of pages) {
			await this.trashPage(page.id);
		}
		return pages.length;
	}

	/**
	 * Appends blocks in batches, then each block's children under it.
	 *
	 * **How to use:** `await writer.append(pageId, blocks)`.
	 * **Where to use:** the import's fill step.
	 * **Design:** recursive, batch-sized to Notion's request limit.
	 */
	public async append(parentId: string, blocks: readonly NotionBlockInput[]): Promise<void> {
		for (let start = 0; start < blocks.length; start += APPEND_BATCH_SIZE) {
			const batch = blocks.slice(start, start + APPEND_BATCH_SIZE);
			const appended = await this._client.request(
				{ method: "PATCH", path: `/blocks/${parentId}/children`, body: { children: batch.map(requestBlockWithRows) } },
				AppendedSchema,
			);
			for (const [index, block] of batch.entries()) {
				const id = appended.results.at(index)?.id;
				const childrenLeft = childrenLeftFor(block);
				if (id !== undefined && childrenLeft.length > 0) {
					await this.append(id, childrenLeft);
				}
			}
		}
	}

	/**
	 * Uploads a repository image; answers what a block or cover refers to it by.
	 *
	 * **How to use:** `const id = await writer.uploadImage("cover.png", bytes, "image/png")`.
	 * **Where to use:** the import and the home layout.
	 * **Design:** Notion's two-step upload (create, then send).
	 */
	public async uploadImage(name: string, bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<string> {
		const upload = await this._client.request({ method: "POST", path: "/file_uploads", body: { filename: name, content_type: contentType } }, FileUploadSchema);
		const form = new FormData();
		form.set("file", new Blob([bytes], { type: contentType }), name);
		await this._client.sendForm(`/file_uploads/${upload.id}/send`, form);
		return upload.id;
	}

	/**
	 * A data source with its properties and parent.
	 *
	 * **Design:** validated read.
	 */
	private dataSource(dataSourceId: string): Promise<z.output<typeof DataSourceSchema>> {
		return this._client.request({ method: "GET", path: `/data_sources/${dataSourceId}` }, DataSourceSchema);
	}

	/**
	 * Adds or changes a data source's properties.
	 *
	 * **Design:** validated write; answers the updated data source.
	 */
	private updateDataSource(dataSourceId: string, properties: object): Promise<z.output<typeof DataSourceSchema>> {
		return this._client.request({ method: "PATCH", path: `/data_sources/${dataSourceId}`, body: { properties } }, DataSourceSchema);
	}

	/**
	 * Creates one database with the docs schema; answers its data source id.
	 *
	 * **Design:** throws when Notion answers without a data source, rather than return a bad id.
	 */
	private async createDatabase(parentPageId: string, title: string, statuses: readonly string[]): Promise<string> {
		const created = await this._client.request(
			{
				method: "POST",
				path: "/databases",
				body: {
					parent: { type: "page_id", page_id: parentPageId },
					title: [{ type: "text", text: { content: title } }],
					initial_data_source: { properties: databaseProperties(statuses) },
				},
			},
			CreatedDatabaseSchema,
		);
		const [dataSource] = created.data_sources;
		if (dataSource === undefined) {
			throw new Error(`Notion created "${title}" with no data source`);
		}
		return dataSource.id;
	}
}
