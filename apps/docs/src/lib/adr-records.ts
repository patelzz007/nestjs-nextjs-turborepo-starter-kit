/**
 * The architecture decision records' consistency check (ADR Zero, 2026-12-08). Every record in `docs/adr/` opens
 * with an "ADR metadata" table (lifecycle, implementation, validity, supersession and amendment links, last
 * verified); `docs/adr/README.md` is the one index. This module reads both and lists every disagreement, so the
 * index, the records and their links cannot drift apart unnoticed. It imports nothing but zod, so a script can run
 * it with Node's own TypeScript support.
 */
import { z } from "zod";

/** Where a decision stands (`docs/adr/README.md`, "The three fields"). */
export const AdrLifecycleSchema = z.enum(["Proposed", "Accepted", "Rejected", "Superseded", "Deprecated"]);
export type AdrLifecycle = z.output<typeof AdrLifecycleSchema>;

/** How far the code follows a decision. */
export const AdrImplementationSchema = z.enum(["Not implemented", "Partially implemented", "Implemented", "Implementation diverged", "Unverified", "Not applicable"]);
export type AdrImplementation = z.output<typeof AdrImplementationSchema>;

/** Whether a reader can rely on a decision's text today. */
export const AdrValiditySchema = z.enum(["Current", "Partially current", "Historical", "Conflicting", "Unverified"]);
export type AdrValidity = z.output<typeof AdrValiditySchema>;

/** The cell value meaning "no links". */
const NONE = "—";

/** A calendar date as the metadata writes it. */
const LAST_VERIFIED_PATTERN = /^\d{4}-\d{2}-\d{2}$/u;

/** The metadata table's rows, by field name: every field present, none extra. */
const MetadataRowsSchema = z
	.object({
		Lifecycle: AdrLifecycleSchema,
		Implementation: AdrImplementationSchema,
		Validity: AdrValiditySchema,
		Supersedes: z.string(),
		"Superseded by": z.string(),
		Amends: z.string(),
		"Amended by": z.string(),
		"Last verified": z.string().regex(LAST_VERIFIED_PATTERN, "write the date as YYYY-MM-DD"),
	})
	.strict();

/** The `## ADR metadata` heading, the table's header and separator, then its rows. */
const METADATA_PATTERN = /^## ADR metadata\n\n\| Field \| Value \|\n\| --- \| --- \|\n(?<rows>(?:\|.*\|\n?)+)/mu;
/** One `| Field | Value |` row. */
const ROW_PATTERN = /^\| (?<field>[^|]+?) \| (?<value>.+) \|$/u;
/** One link in a relationship cell: `[ADR 067](067-name.md)`, optionally followed by ` (in part)`. */
const LINK_PATTERN = /^\[[^\]]+\]\((?<target>[\w.-]+\.md)\)(?<part> \(in part\))?$/u;
/** Links in one cell are separated by a comma and a space. */
const LINK_SEPARATOR = ", ";

/** One link from a record to another record. */
export interface AdrLink {
	/** The other record's file name, e.g. `067-unified-authorization-model.md`. */
	readonly file: string;
	/** Only part of the decision is replaced or amended. */
	readonly inPart: boolean;
}

/** One record's metadata, as its table states it. */
export interface AdrRecord {
	readonly file: string;
	readonly lifecycle: AdrLifecycle;
	readonly implementation: AdrImplementation;
	readonly validity: AdrValidity;
	readonly supersedes: readonly AdrLink[];
	readonly supersededBy: readonly AdrLink[];
	readonly amends: readonly AdrLink[];
	readonly amendedBy: readonly AdrLink[];
	readonly lastVerified: string;
}

/**
 * A record whose metadata table cannot be read, naming the file so the broken record is found at once.
 *
 * **How to use:** thrown by {@link parseAdrRecord}; the ADR test fails with its message.
 * **Where to use:** reading `docs/adr/`.
 * **Design:** a named error carrying the file (Single Responsibility: reading fails loudly, checking lists problems).
 */
export class AdrRecordError extends Error {
	/**
	 * @param file the record's file name
	 * @param detail what is wrong
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message starts with the file.
	 */
	public constructor(
		public readonly file: string,
		detail: string,
	) {
		super(`${file}: ${detail}`);
		this.name = "AdrRecordError";
	}
}

/**
 * The links in one relationship cell: none for `—`, else each `[label](file.md)` with its "(in part)" flag.
 *
 * **How to use:** `linksOf(file, "[ADR 058](058-x.md) (in part)")`.
 * **Where to use:** {@link parseAdrRecord}.
 * **Design:** strict: a cell that is not exactly links and separators is an error, never silently skipped.
 */
function linksOf(file: string, cell: string): readonly AdrLink[] {
	if (cell === NONE) {
		return [];
	}
	return cell.split(LINK_SEPARATOR).map((item: string): AdrLink => {
		const link = LINK_PATTERN.exec(item);
		if (link?.groups === undefined) {
			throw new AdrRecordError(file, `unreadable link "${item}": write [ADR 001](001-name.md), optionally followed by " (in part)"`);
		}
		const { target = "", part } = link.groups;
		return { file: target, inPart: part !== undefined };
	});
}

/**
 * Reads one record's `## ADR metadata` table.
 *
 * **How to use:** `parseAdrRecord("067-unified-authorization-model.md", source)`; throws {@link AdrRecordError}.
 * **Where to use:** the ADR test, over every file in `docs/adr/` except the index.
 * **Design:** validation at the boundary with zod; the result is plain data for {@link checkAdrRecords}.
 */
export function parseAdrRecord(file: string, source: string): AdrRecord {
	const table = METADATA_PATTERN.exec(source);
	if (table?.groups === undefined) {
		throw new AdrRecordError(file, "missing the `## ADR metadata` table right after the front matter");
	}
	const { rows = "" } = table.groups;
	const fields = new Map<string, string>();
	for (const line of rows.split("\n").filter((row: string): boolean => row !== "")) {
		const row = ROW_PATTERN.exec(line);
		if (row?.groups === undefined) {
			throw new AdrRecordError(file, `unreadable metadata row "${line}"`);
		}
		const { field = "", value = "" } = row.groups;
		if (fields.has(field)) {
			throw new AdrRecordError(file, `the metadata field "${field}" appears twice`);
		}
		fields.set(field, value);
	}
	const parsed = MetadataRowsSchema.safeParse(Object.fromEntries(fields));
	if (!parsed.success) {
		throw new AdrRecordError(file, z.prettifyError(parsed.error));
	}
	const { data } = parsed;
	return {
		file,
		lifecycle: data.Lifecycle,
		implementation: data.Implementation,
		validity: data.Validity,
		supersedes: linksOf(file, data.Supersedes),
		supersededBy: linksOf(file, data["Superseded by"]),
		amends: linksOf(file, data.Amends),
		amendedBy: linksOf(file, data["Amended by"]),
		lastVerified: data["Last verified"],
	};
}

/** A numbered record's file name: three digits, a dash, the title in kebab case. */
const NUMBERED_FILE_PATTERN = /^(?<number>\d{3})-[a-z0-9-]+\.md$/u;
/** Records that predate numbering and keep their names so links stay valid. */
const UNNUMBERED_FILES: ReadonlySet<string> = new Set(["rabbitmq-placeholder.md"]);
/** The index's statement of the next free number. */
const NEXT_NUMBER_PATTERN = /The next free number is \*\*(?<next>\d{3})\*\*/u;

/**
 * Numbering problems: badly named files, numbers used twice, and an index whose "next free number" is wrong.
 *
 * **How to use:** called by {@link checkAdrRecords}.
 * **Where to use:** there only.
 * **Design:** one concern per helper, so each rule reads on its own.
 */
function numberingProblems(records: readonly AdrRecord[], index: string): readonly string[] {
	const problems: string[] = [];
	const owners = new Map<string, string>();
	let highest = 0;
	for (const { file } of records) {
		const named = NUMBERED_FILE_PATTERN.exec(file);
		if (named?.groups === undefined) {
			if (!UNNUMBERED_FILES.has(file)) {
				problems.push(`${file}: an ADR file is named NNN-title-in-kebab-case.md`);
			}
			continue;
		}
		const { number = "" } = named.groups;
		const owner = owners.get(number);
		if (owner !== undefined) {
			problems.push(`${file}: number ${number} is already used by ${owner}`);
		}
		owners.set(number, file);
		highest = Math.max(highest, Number(number));
	}
	const stated = NEXT_NUMBER_PATTERN.exec(index);
	const expected = String(highest + 1).padStart(3, "0");
	if (stated?.groups === undefined) {
		problems.push(`index: say "The next free number is **${expected}**"`);
	} else if (stated.groups.next !== expected) {
		problems.push(`index: the next free number is ${expected}, not ${String(stated.groups.next)}`);
	}
	return problems;
}

/** The four relationship fields of a record. */
type AdrRelation = "supersedes" | "supersededBy" | "amends" | "amendedBy";

/** Each relationship, its reverse, and the metadata label it is written under. */
const RELATIONS: readonly { readonly relation: AdrRelation; readonly inverse: AdrRelation; readonly label: string; readonly inverseLabel: string }[] = [
	{ relation: "supersedes", inverse: "supersededBy", label: "Supersedes", inverseLabel: "Superseded by" },
	{ relation: "supersededBy", inverse: "supersedes", label: "Superseded by", inverseLabel: "Supersedes" },
	{ relation: "amends", inverse: "amendedBy", label: "Amends", inverseLabel: "Amended by" },
	{ relation: "amendedBy", inverse: "amends", label: "Amended by", inverseLabel: "Amends" },
];

/**
 * Link problems: a link to a file that is not a record, a link without its reverse in the other record, and two
 * records that disagree on "(in part)".
 *
 * **How to use:** called by {@link checkAdrRecords}.
 * **Where to use:** there only.
 * **Design:** table-driven over {@link RELATIONS}, so all four fields follow one rule.
 */
function relationProblems(records: readonly AdrRecord[], byFile: ReadonlyMap<string, AdrRecord>): readonly string[] {
	const problems: string[] = [];
	for (const record of records) {
		for (const { relation, inverse, label, inverseLabel } of RELATIONS) {
			for (const link of record[relation]) {
				const other = byFile.get(link.file);
				if (other === undefined) {
					problems.push(`${record.file}: "${label}" names ${link.file}, which is not an ADR`);
					continue;
				}
				const back = other[inverse].find((candidate: AdrLink): boolean => candidate.file === record.file);
				if (back === undefined) {
					problems.push(`${record.file}: "${label}" names ${link.file}, but ${link.file} has no "${inverseLabel}" link back`);
				} else if (back.inPart !== link.inPart) {
					problems.push(`${record.file} and ${link.file} disagree on whether "${label}" is "(in part)"`);
				}
			}
		}
	}
	return problems;
}

/** Lifecycles that close a decision: nothing is to be built from them. */
const CLOSED_LIFECYCLES: ReadonlySet<AdrLifecycle> = new Set<AdrLifecycle>(["Superseded", "Deprecated", "Rejected"]);

/**
 * Lifecycle problems: "Superseded" only with a whole "Superseded by" link (and the reverse), and "Historical"
 * validity exactly for closed records, so a historical decision is never presented as current.
 *
 * **How to use:** called by {@link checkAdrRecords}.
 * **Where to use:** there only.
 * **Design:** pure, per record.
 */
function lifecycleProblems(record: AdrRecord): readonly string[] {
	const problems: string[] = [];
	const whollyReplaced = record.supersededBy.some((link: AdrLink): boolean => !link.inPart);
	if (record.lifecycle === "Superseded" && !whollyReplaced) {
		problems.push(`${record.file}: a Superseded record names its successor under "Superseded by", without "(in part)"`);
	}
	if (record.lifecycle !== "Superseded" && whollyReplaced) {
		problems.push(`${record.file}: it is wholly superseded, so its lifecycle is Superseded, not ${record.lifecycle}`);
	}
	const closed = CLOSED_LIFECYCLES.has(record.lifecycle);
	if (closed && record.validity !== "Historical") {
		problems.push(`${record.file}: a ${record.lifecycle} record's validity is Historical, not ${record.validity}`);
	}
	if (!closed && record.validity === "Historical") {
		problems.push(`${record.file}: only a superseded, deprecated or rejected record is Historical`);
	}
	return problems;
}

/** A page that lists every ADR once in a table, and the shape of its rows. */
interface AdrListing {
	/** How problems name the page. */
	readonly name: string;
	/** One row: named groups `file`, `lifecycle`, `implementation`, `validity`, and optionally `supersededBy`. */
	readonly rowPattern: RegExp;
}

/** The index's "Every decision" table: link, decision, lifecycle, implementation, validity. */
const INDEX_LISTING: AdrListing = {
	name: "index",
	rowPattern: /^\| \[[^\]]+\]\((?<file>[\w.-]+\.md)\) \| [^|]+ \| (?<lifecycle>[^|]+) \| (?<implementation>[^|]+) \| (?<validity>[^|]+) \|$/u,
};

/** The Notion mapping (`docs/notion-sync/adr-mapping.md`): id, title, Git link, Notion page, the three fields, superseded by, last verified. */
const MAPPING_LISTING: AdrListing = {
	name: "mapping",
	rowPattern:
		/^\| [^|]+ \| [^|]+ \| \[[^\]]+\]\(\.\.\/adr\/(?<file>[\w.-]+\.md)\) \| [^|]+ \| (?<lifecycle>[^|]+) \| (?<implementation>[^|]+) \| (?<validity>[^|]+) \| (?<supersededBy>[^|]+) \| [^|]+ \|$/u,
};

/**
 * How a listing names a record: `ADR 067` for a numbered one, its file name otherwise.
 *
 * **How to use:** `labelOf("067-x.md")` → `"ADR 067"`.
 * **Where to use:** {@link describeLinks}.
 * **Design:** one spelling, so a listing's cell can be compared exactly.
 */
function labelOf(file: string): string {
	const named = NUMBERED_FILE_PATTERN.exec(file);
	if (named?.groups === undefined) {
		return file;
	}
	const { number = "" } = named.groups;
	return `ADR ${number}`;
}

/**
 * A relationship field as a listing writes it: `ADR 067 (in part), ADR 106`, or `—` for none.
 *
 * **How to use:** `describeLinks(record.supersededBy)`.
 * **Where to use:** {@link listingProblems}.
 * **Design:** the inverse of reading a metadata cell, without the Markdown links.
 */
function describeLinks(links: readonly AdrLink[]): string {
	if (links.length === 0) {
		return NONE;
	}
	return links.map((link: AdrLink): string => `${labelOf(link.file)}${link.inPart ? " (in part)" : ""}`).join(LINK_SEPARATOR);
}

/**
 * Listing problems: a record missing from the listing or listed twice, a row for a file that is not a record, and a
 * row whose lifecycle, implementation, validity (or "superseded by", where the listing shows it) differs from the
 * record's own table.
 *
 * **How to use:** called by {@link checkAdrRecords} for the index and {@link checkAdrMapping} for the Notion mapping.
 * **Where to use:** there only.
 * **Design:** one rule for every listing (Open/Closed: a new listing is a new {@link AdrListing}); the record's own
 * table is the source and each listing must agree with it.
 */
function listingProblems(listing: AdrListing, records: readonly AdrRecord[], text: string): readonly string[] {
	const byFile = new Map<string, AdrRecord>(records.map((record: AdrRecord): [string, AdrRecord] => [record.file, record]));
	const problems: string[] = [];
	const listed = new Map<string, number>();
	for (const line of text.split("\n")) {
		const row = listing.rowPattern.exec(line);
		if (row?.groups === undefined) {
			continue;
		}
		const { file = "", lifecycle = "", implementation = "", validity = "", supersededBy } = row.groups;
		listed.set(file, (listed.get(file) ?? 0) + 1);
		const record = byFile.get(file);
		if (record === undefined) {
			problems.push(`${listing.name}: lists ${file}, which is not an ADR`);
			continue;
		}
		const cells: { readonly field: string; readonly shown: string; readonly recorded: string }[] = [
			{ field: "lifecycle", shown: lifecycle, recorded: record.lifecycle },
			{ field: "implementation", shown: implementation, recorded: record.implementation },
			{ field: "validity", shown: validity, recorded: record.validity },
		];
		if (supersededBy !== undefined) {
			cells.push({ field: "superseded by", shown: supersededBy, recorded: describeLinks(record.supersededBy) });
		}
		for (const { field, shown, recorded } of cells) {
			if (shown !== recorded) {
				problems.push(`${listing.name}: ${file}'s ${field} is "${shown}", but its metadata says "${recorded}"`);
			}
		}
	}
	for (const { file } of records) {
		const count = listed.get(file) ?? 0;
		if (count !== 1) {
			problems.push(`${listing.name}: ${file} is listed ${String(count)} times; list every ADR once`);
		}
	}
	return problems;
}

/**
 * Every disagreement between the records and the index; empty when they are consistent.
 *
 * **How to use:** `checkAdrRecords(files.map((file) => parseAdrRecord(file, read(file))), read("README.md"))`.
 * **Where to use:** the ADR test (and a future `pnpm docs:check`).
 * **Design:** returns all problems at once rather than stopping at the first, so one run shows the whole fix.
 */
export function checkAdrRecords(records: readonly AdrRecord[], index: string): readonly string[] {
	const byFile = new Map<string, AdrRecord>(records.map((record: AdrRecord): [string, AdrRecord] => [record.file, record]));
	return [
		...numberingProblems(records, index),
		...relationProblems(records, byFile),
		...records.flatMap((record: AdrRecord): readonly string[] => lifecycleProblems(record)),
		...listingProblems(INDEX_LISTING, records, index),
	];
}

/**
 * Every disagreement between the records and the Notion mapping (`docs/notion-sync/adr-mapping.md`); empty when it
 * lists every record once with the record's own lifecycle, implementation, validity and "superseded by".
 *
 * **How to use:** `checkAdrMapping(records, read("docs/notion-sync/adr-mapping.md"))`.
 * **Where to use:** the ADR test.
 * **Design:** the same listing rule as the index, so the mirror's map cannot drift from Git.
 */
export function checkAdrMapping(records: readonly AdrRecord[], mapping: string): readonly string[] {
	return listingProblems(MAPPING_LISTING, records, mapping);
}
