import { z } from "zod";

import { DocsCollectionSchema, DocsSourceKindSchema } from "./document.ts";
import { parseJson } from "./json.ts";

/**
 * `docs/sync/manifest.json`: which generated file came from which document. It is what makes a sync
 * repeatable and rebuildable, and it lives in the repository, so it only advances when a pull request merges:
 * a sync that fails or never merges can never skip a change (plan §6, invariant 7).
 */

export const MANIFEST_PATH = "docs/sync/manifest.json";
export const REDIRECTS_PATH = "docs/sync/redirects.json";
export const SYNCED_IMAGES_FOLDER = "docs/images/synced";
const MANIFEST_VERSION = 1;
const JSON_INDENT = "\t";

const TextSchema = z.string().min(1);

export const ManifestEntrySchema = z
	.object({
		source: DocsSourceKindSchema,
		sourceId: TextSchema,
		sourceUrl: z.url().nullable(),
		collection: DocsCollectionSchema,
		slug: TextSchema,
		title: TextSchema,
		/** Earlier slugs, oldest first: they become permanent redirects. */
		previousSlugs: z.array(TextSchema),
		section: TextSchema.nullable(),
		order: z.number().int().positive().nullable(),
		filePath: TextSchema,
		/** SHA-256 of the generated file. */
		contentHash: TextSchema,
		converterVersion: z.number().int().nonnegative(),
		editedAt: z.number().int(),
		lastRunId: TextSchema,
		/** The documents this page links to, so a renamed target re-renders it and a linked page cannot quietly vanish. */
		links: z.array(TextSchema),
		/** The synced files this page uses, so one still in use is never deleted. */
		assets: z.array(TextSchema),
	})
	.strict();
export type ManifestEntry = z.output<typeof ManifestEntrySchema>;

/** A page that left the site: its record keeps old links redirecting and answers "where did it go?". */
export const ManifestTombstoneSchema = z
	.object({
		source: DocsSourceKindSchema,
		sourceId: TextSchema,
		collection: DocsCollectionSchema,
		slug: TextSchema,
		lastRunId: TextSchema,
	})
	.strict();
export type ManifestTombstone = z.output<typeof ManifestTombstoneSchema>;

export const ManifestSchema = z
	.object({
		version: z.literal(MANIFEST_VERSION),
		entries: z.array(ManifestEntrySchema),
		tombstones: z.array(ManifestTombstoneSchema),
	})
	.strict();
export type Manifest = z.output<typeof ManifestSchema>;

export const EMPTY_MANIFEST: Manifest = { version: MANIFEST_VERSION, entries: [], tombstones: [] };

/**
 * A manifest that does not match the schema: a workspace-level problem, so the batch stops.
 *
 * **How to use:** thrown by {@link parseManifest}; catch it where a run decides to stop.
 * **Where to use:** the sync engine's run boundary.
 * **Design:** a named error type, so the engine tells a corrupt manifest from a single document's failure.
 */
export class CorruptManifestError extends Error {
	/**
	 * @param detail what was wrong (the parser's or the schema's message).
	 *
	 * **How to use:** `new CorruptManifestError(String(error))`.
	 * **Where to use:** {@link parseManifest}.
	 * **Design:** the message names the file, so the log says where to look.
	 */
	public constructor(detail: string) {
		super(`${MANIFEST_PATH} is corrupt: ${detail}`);
		this.name = "CorruptManifestError";
	}
}

/**
 * The manifest stored in `text`. Throws {@link CorruptManifestError} on invalid JSON or a schema mismatch.
 *
 * **How to use:** `parseManifest(await readFile(MANIFEST_PATH, "utf8"))`.
 * **Where to use:** the sync engine and the checks that read `docs/sync/manifest.json`.
 * **Design:** a Zod boundary (rules/28) that turns both failure kinds into one domain error.
 */
export function parseManifest(text: string): Manifest {
	try {
		return ManifestSchema.parse(parseJson(text));
	} catch (error) {
		// Only JSON.parse (SyntaxError) and the schema (ZodError) throw here; both read as "Name: message".
		throw new CorruptManifestError(String(error));
	}
}

/**
 * Orders records by `sourceId` (code-unit order, locale-independent).
 *
 * **Design:** a comparator shared by entries and tombstones (DRY).
 */
function byIdentity(left: { readonly sourceId: string }, right: { readonly sourceId: string }): number {
	return left.sourceId < right.sourceId ? -1 : Number(left.sourceId > right.sourceId);
}

/**
 * The manifest as stored: sorted, tab-indented, newline-terminated, so the same state always gives the same bytes.
 *
 * **How to use:** `await writeFile(MANIFEST_PATH, serialiseManifest(manifest))`.
 * **Where to use:** the sync engine, when it writes the manifest.
 * **Design:** pure, deterministic serialisation (a stable diff in pull requests).
 */
export function serialiseManifest(manifest: Manifest): string {
	const sorted: Manifest = { ...manifest, entries: [...manifest.entries].sort(byIdentity), tombstones: [...manifest.tombstones].sort(byIdentity) };
	return `${JSON.stringify(sorted, null, JSON_INDENT)}\n`;
}
