import { describe, expect, it } from "vitest";

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { AdrRecordError, checkAdrMapping, checkAdrRecords, parseAdrRecord, type AdrRecord } from "../adr-records";

const ADR_DIR = fileURLToPath(new URL("../../../../../docs/adr/", import.meta.url));
const MAPPING_FILE = fileURLToPath(new URL("../../../../../docs/notion-sync/adr-mapping.md", import.meta.url));
const INDEX_FILE = "README.md";

interface MetadataFields {
	readonly lifecycle?: string;
	readonly implementation?: string;
	readonly validity?: string;
	readonly supersedes?: string;
	readonly supersededBy?: string;
	readonly amends?: string;
	readonly amendedBy?: string;
	readonly lastVerified?: string;
}

/** A record's source with a metadata table; every field defaults to an ordinary accepted, built decision. */
function recordSource(fields: MetadataFields = {}): string {
	return [
		"---",
		"title: x",
		"---",
		"",
		"## ADR metadata",
		"",
		"| Field | Value |",
		"| --- | --- |",
		`| Lifecycle | ${fields.lifecycle ?? "Accepted"} |`,
		`| Implementation | ${fields.implementation ?? "Implemented"} |`,
		`| Validity | ${fields.validity ?? "Current"} |`,
		`| Supersedes | ${fields.supersedes ?? "—"} |`,
		`| Superseded by | ${fields.supersededBy ?? "—"} |`,
		`| Amends | ${fields.amends ?? "—"} |`,
		`| Amended by | ${fields.amendedBy ?? "—"} |`,
		`| Last verified | ${fields.lastVerified ?? "2026-12-08"} |`,
		"",
		"## Status",
		"",
		"Accepted.",
	].join("\n");
}

/** A plain record, built through the parser so the fixtures stay in the real shape. */
function record(file: string, fields: MetadataFields = {}): AdrRecord {
	return parseAdrRecord(file, recordSource(fields));
}

/** An index row for a record, matching its metadata unless overridden. */
function indexRow(entry: AdrRecord, lifecycle: string = entry.lifecycle): string {
	return `| [x](${entry.file}) | A decision | ${lifecycle} | ${entry.implementation} | ${entry.validity} |`;
}

/** An index listing the records once each, with the right next number. */
function indexOf(records: readonly AdrRecord[], next: string): string {
	return [
		`The next free number is **${next}**.`,
		"",
		"| ADR | Decision | Lifecycle | Implementation | Validity |",
		"| --- | --- | --- | --- | --- |",
		...records.map((entry: AdrRecord): string => indexRow(entry)),
	].join("\n");
}

describe("parseAdrRecord", () => {
	it("should read every field, with each link's file and whether it is only in part", () => {
		const parsed = parseAdrRecord(
			"058-x.md",
			recordSource({ supersedes: "[ADR 017](017-a.md) (in part), [ADR 026](026-b.md)", amendedBy: "[ADR 102](102-c.md)", validity: "Partially current" }),
		);

		expect(parsed).toEqual({
			file: "058-x.md",
			lifecycle: "Accepted",
			implementation: "Implemented",
			validity: "Partially current",
			supersedes: [
				{ file: "017-a.md", inPart: true },
				{ file: "026-b.md", inPart: false },
			],
			supersededBy: [],
			amends: [],
			amendedBy: [{ file: "102-c.md", inPart: false }],
			lastVerified: "2026-12-08",
		});
	});

	it("should refuse a record without the metadata table, naming the file", () => {
		expect(() => parseAdrRecord("001-x.md", "---\ntitle: x\n---\n\n## Status\n")).toThrow(
			new AdrRecordError("001-x.md", "missing the `## ADR metadata` table right after the front matter"),
		);
	});

	it("should refuse a row it cannot read", () => {
		const source = recordSource().replace("| Lifecycle | Accepted |", "|Lifecycle|Accepted|");

		expect(() => parseAdrRecord("001-x.md", source)).toThrow('001-x.md: unreadable metadata row "|Lifecycle|Accepted|"');
	});

	it("should refuse a field written twice", () => {
		const source = recordSource().replace("| Amends | — |", "| Amends | — |\n| Amends | — |");

		expect(() => parseAdrRecord("001-x.md", source)).toThrow('001-x.md: the metadata field "Amends" appears twice');
	});

	it("should refuse a value outside its list, a missing field, an extra field and a badly written date", () => {
		expect(() => parseAdrRecord("001-x.md", recordSource({ lifecycle: "Approved" }))).toThrow(AdrRecordError);
		expect(() => parseAdrRecord("001-x.md", recordSource().replace("| Amends | — |\n", ""))).toThrow(AdrRecordError);
		expect(() => parseAdrRecord("001-x.md", recordSource().replace("| Amends | — |", "| Amends | — |\n| Owner | me |"))).toThrow(AdrRecordError);
		expect(() => parseAdrRecord("001-x.md", recordSource({ lastVerified: "8 Dec 2026" }))).toThrow("write the date as YYYY-MM-DD");
	});

	it("should refuse a relationship cell that is not links", () => {
		expect(() => parseAdrRecord("001-x.md", recordSource({ supersedes: "ADR 017" }))).toThrow('001-x.md: unreadable link "ADR 017"');
	});
});

describe("checkAdrRecords", () => {
	const old = record("001-old.md", { supersededBy: "[ADR 002](002-new.md) (in part)", validity: "Partially current" });
	const replacement = record("002-new.md", { supersedes: "[ADR 001](001-old.md) (in part)" });
	const placeholder = record("rabbitmq-placeholder.md", {
		lifecycle: "Superseded",
		implementation: "Not applicable",
		validity: "Historical",
		supersededBy: "[ADR 003](003-gone.md)",
	});
	const successor = record("003-gone.md", { supersedes: "[RabbitMQ placeholder](rabbitmq-placeholder.md)" });
	const consistent = [old, replacement, placeholder, successor];

	it("should find nothing wrong in a consistent set", () => {
		expect(checkAdrRecords(consistent, indexOf(consistent, "004"))).toEqual([]);
	});

	it("should report a badly named file and a number used twice", () => {
		const records = [record("001-a.md"), record("001-b.md"), record("Notes.md")];

		expect(checkAdrRecords(records, indexOf(records, "002"))).toEqual([
			"001-b.md: number 001 is already used by 001-a.md",
			"Notes.md: an ADR file is named NNN-title-in-kebab-case.md",
		]);
	});

	it("should report a wrong or missing next free number", () => {
		const records = [record("001-a.md")];

		expect(checkAdrRecords(records, indexOf(records, "005"))).toEqual(["index: the next free number is 002, not 005"]);
		expect(checkAdrRecords(records, indexOf(records, "002").replace("The next free number is **002**.", ""))).toEqual(['index: say "The next free number is **002**"']);
	});

	it("should report a link to a file that is not an ADR", () => {
		const records = [record("001-a.md", { amends: "[ADR 009](009-missing.md)" })];

		expect(checkAdrRecords(records, indexOf(records, "002"))).toEqual(['001-a.md: "Amends" names 009-missing.md, which is not an ADR']);
	});

	it("should report a link with no link back, and two records that disagree on in part", () => {
		const amending = record("001-a.md", { amends: "[ADR 002](002-b.md)" });
		const amended = record("002-b.md");
		const replaced = record("003-c.md", { supersededBy: "[ADR 004](004-d.md) (in part)", validity: "Partially current" });
		const replacing = record("004-d.md", { supersedes: "[ADR 003](003-c.md)" });
		const records = [amending, amended, replaced, replacing];

		expect(checkAdrRecords(records, indexOf(records, "005"))).toEqual([
			'001-a.md: "Amends" names 002-b.md, but 002-b.md has no "Amended by" link back',
			'003-c.md and 004-d.md disagree on whether "Superseded by" is "(in part)"',
			'004-d.md and 003-c.md disagree on whether "Supersedes" is "(in part)"',
		]);
	});

	it("should hold the lifecycle to its links and validity", () => {
		const supersededAlone = record("001-a.md", { lifecycle: "Superseded", implementation: "Not applicable", validity: "Historical" });
		const acceptedButReplaced = record("002-b.md", { supersededBy: "[ADR 003](003-c.md)" });
		const successorOfB = record("003-c.md", { supersedes: "[ADR 002](002-b.md)" });
		const deprecatedCurrent = record("004-d.md", { lifecycle: "Deprecated", implementation: "Not applicable" });
		const acceptedHistorical = record("005-e.md", { validity: "Historical" });
		const records = [supersededAlone, acceptedButReplaced, successorOfB, deprecatedCurrent, acceptedHistorical];

		expect(checkAdrRecords(records, indexOf(records, "006"))).toEqual([
			'001-a.md: a Superseded record names its successor under "Superseded by", without "(in part)"',
			"002-b.md: it is wholly superseded, so its lifecycle is Superseded, not Accepted",
			"004-d.md: a Deprecated record's validity is Historical, not Current",
			"005-e.md: only a superseded, deprecated or rejected record is Historical",
		]);
	});

	it("should report a record missing from the index, listed twice, a row for a non-ADR and a cell that disagrees", () => {
		const first = record("001-a.md");
		const second = record("002-b.md");
		const records = [first, second];
		const index = [
			"The next free number is **003**.",
			indexRow(first, "Proposed"),
			indexRow(first),
			"| [x](009-missing.md) | A decision | Accepted | Implemented | Current |",
			"| Proposed | none |",
		].join("\n");

		expect(checkAdrRecords(records, index)).toEqual([
			'index: 001-a.md\'s lifecycle is "Proposed", but its metadata says "Accepted"',
			"index: lists 009-missing.md, which is not an ADR",
			"index: 001-a.md is listed 2 times; list every ADR once",
			"index: 002-b.md is listed 0 times; list every ADR once",
		]);
	});
});

/** A mapping row for a record: id, title, Git link, Notion page, the three fields, superseded by, last verified. */
function mappingRow(entry: AdrRecord, supersededBy: string, validity: string = entry.validity): string {
	return `| ADR | Title | [${entry.file}](../adr/${entry.file}) | Created on first mirror | ${entry.lifecycle} | ${entry.implementation} | ${validity} | ${supersededBy} | 2026-12-08 |`;
}

describe("checkAdrMapping", () => {
	const replaced = record("001-a.md", { supersededBy: "[ADR 002](002-b.md) (in part), [P](rabbitmq-placeholder.md)", validity: "Partially current" });
	const replacing = record("002-b.md", { supersedes: "[ADR 001](001-a.md) (in part)" });
	const placeholder = record("rabbitmq-placeholder.md", { supersedes: "[ADR 001](001-a.md)" });

	it("should accept a mapping that lists every record once, as the records state", () => {
		const mapping = [mappingRow(replaced, "ADR 002 (in part), rabbitmq-placeholder.md"), mappingRow(replacing, "—"), mappingRow(placeholder, "—"), "| Item | State |"].join(
			"\n",
		);

		expect(checkAdrMapping([replaced, replacing, placeholder], mapping)).toEqual([]);
	});

	it("should report a stale field, a stale successor and a missing record", () => {
		const mapping = [mappingRow(replaced, "ADR 002", "Current"), mappingRow(placeholder, "—")].join("\n");

		expect(checkAdrMapping([replaced, replacing, placeholder], mapping)).toEqual([
			'mapping: 001-a.md\'s validity is "Current", but its metadata says "Partially current"',
			'mapping: 001-a.md\'s superseded by is "ADR 002", but its metadata says "ADR 002 (in part), rabbitmq-placeholder.md"',
			"mapping: 002-b.md is listed 0 times; list every ADR once",
		]);
	});
});

describe("docs/adr", () => {
	const files = readdirSync(ADR_DIR).filter((file: string): boolean => file.endsWith(".md") && file !== INDEX_FILE);
	const records = files.map((file: string): AdrRecord => parseAdrRecord(file, readFileSync(`${ADR_DIR}${file}`, "utf8")));

	it("should have a readable metadata table in every record, and agree with its index", () => {
		expect(checkAdrRecords(records, readFileSync(`${ADR_DIR}${INDEX_FILE}`, "utf8"))).toEqual([]);
	});

	it("should agree with the Notion mapping", () => {
		expect(checkAdrMapping(records, readFileSync(MAPPING_FILE, "utf8"))).toEqual([]);
	});
});
