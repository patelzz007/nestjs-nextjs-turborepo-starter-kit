import { Readable } from "node:stream";

import { AuthorizationError, type ActorContext, type Clock } from "@kit/core";
import type { JsonValue } from "@kit/core/contracts";
import type { PersonalDataExportRegistry } from "@kit/personal-data";
import { zipArchiveStream } from "@kit/storage";

import { PERSONAL_DATA_EXPORT_CONTENT_TYPE, PERSONAL_DATA_EXPORT_FORMAT_VERSION, type PersonalDataManifest } from "./contracts/personal-data";

/** Whose data an exporter reads, and the person's own actor (each exporter reads under the person's RLS context). */
export interface PersonalDataExportSubject<TOperation extends string = string> {
	readonly actor: ActorContext<TOperation>;
	readonly userId: string;
}

/** One section of the export, ready to write: its file name and its JSON. */
export interface PersonalDataArchiveFile {
	readonly file: string;
	readonly data: JsonValue;
}

/** Writes the export as one archive (`manifest.json` first, then one JSON file per section), streamed. */
export interface PersonalDataArchivePort {
	archive(manifest: PersonalDataManifest, files: readonly PersonalDataArchiveFile[]): Readable;
}

/**
 * Records the export in the audit trail BEFORE anything leaves the server: which sections and how many records,
 * never the data. Throws when the record can't be written, so nothing is released unaudited. `TRequest` is the
 * product's request (the audit row is the request's).
 */
export interface PersonalDataExportAuditPort<TRequest> {
	recordExport(request: TRequest, summary: JsonValue): Promise<void>;
}

/** The export as a controller streams it. */
export interface PersonalDataExport {
	readonly fileName: string;
	readonly contentType: string;
	readonly body: Readable;
}

export interface PersonalDataExportDependencies<TOperation extends string, TRequest> {
	readonly registry: Pick<PersonalDataExportRegistry<PersonalDataExportSubject<TOperation>>, "exporters">;
	readonly archive: PersonalDataArchivePort;
	readonly audit: PersonalDataExportAuditPort<TRequest>;
	readonly clock: Clock;
}

const ISO_DATE_LENGTH = 10;

/**
 * `2026-11-03` from an instant, for the file name.
 *
 * **Design:** pure helper.
 */
function isoDate(instant: number): string {
	return new Date(instant).toISOString().slice(0, ISO_DATE_LENGTH);
}

/**
 * Assembles "Download my data" from every registered exporter, records the audit row before anything is released,
 * and hands back the archive stream. Only the person themselves: a session impersonating them is refused, so
 * support can't take someone's data that way.
 *
 * **How to use:** `const file = await exportPersonalData({ registry, audit, archive, clock }, actor, request)`.
 * **Where to use:** the "Download my data" route.
 * **Design:** use-case function over ports (registry plug-ins, audit, archive, clock — Dependency Inversion);
 * audit before release.
 */
export async function exportPersonalData<TOperation extends string, TRequest>(
	deps: PersonalDataExportDependencies<TOperation, TRequest>,
	actor: ActorContext<TOperation>,
	request: TRequest,
): Promise<PersonalDataExport> {
	if (actor.kind !== "user" || actor.impersonatorUserId !== null) {
		throw new AuthorizationError({ message: "Only the signed-in person can download their own data (never while impersonating)." });
	}
	const generatedAt = deps.clock.now();
	const files: PersonalDataArchiveFile[] = [];
	const sections: PersonalDataManifest["sections"] = [];
	for (const exporter of deps.registry.exporters()) {
		const content = await exporter.export({ actor, userId: actor.userId });
		const file = `${exporter.section}.json`;
		files.push({ file, data: content.data });
		sections.push({ name: exporter.section, file, description: exporter.description, records: content.records });
	}
	const manifest: PersonalDataManifest = { formatVersion: PERSONAL_DATA_EXPORT_FORMAT_VERSION, generatedAt, userId: actor.userId, sections };
	await deps.audit.recordExport(request, { export: "personal-data", sections: sections.map((section) => ({ name: section.name, records: section.records })) });
	return { fileName: `personal-data-${isoDate(generatedAt)}.zip`, contentType: PERSONAL_DATA_EXPORT_CONTENT_TYPE, body: deps.archive.archive(manifest, files) };
}

/** Two-space JSON: the export is for people to read as well as machines. */
const JSON_INDENT = 2;

/**
 * The export as one streamed ZIP (`manifest.json`, then each section).
 *
 * **How to use:** `archive: new ZipPersonalDataArchive()` in the export's dependencies.
 * **Where to use:** the production binding of {@link PersonalDataArchivePort}.
 * **Design:** Adapter implementing the archive port (stateless).
 */
export class ZipPersonalDataArchive implements PersonalDataArchivePort {
	/**
	 * The manifest and every section as two-space JSON entries of one ZIP stream.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** called by {@link exportPersonalData}.
	 * **Design:** port method.
	 */
	public archive(manifest: PersonalDataManifest, files: readonly PersonalDataArchiveFile[]): Readable {
		const modifiedAt = manifest.generatedAt;
		const entries = [{ file: "manifest.json", data: manifest }, ...files].map((entry) => ({
			name: entry.file,
			modifiedAt,
			open: (): Promise<Readable> => Promise.resolve(Readable.from([Buffer.from(`${JSON.stringify(entry.data, null, JSON_INDENT)}\n`, "utf8")])),
		}));
		return zipArchiveStream(entries);
	}
}
