// @vitest-environment node
// What an export offers and writes: with no keys every data column, in order; with keys, the keyed columns first (a
// key no column shows becomes a bare id read from the row), then the rest; a utility column and a column with no id
// are never offered; the written columns follow the offered order, not the order they were picked in.
import { describe, expect, it } from "vitest";

import { resolveDataTableColumnId } from "@workspace/ui-kit-logic";
import { pickExportColumns, resolveExportColumns, type ExportColumn } from "../export-menu";
import type { DataTableColumns } from "../props";

interface Person {
	readonly name: string;
	readonly email: string;
	readonly city: string;
}

const COLUMNS: DataTableColumns<Person> = [
	{ id: "select" },
	{ accessorKey: "name", header: "Name" },
	{ accessorKey: "email", header: "Email" },
	{ accessorFn: (person: Person): string => person.city, header: "City" },
	{ id: "actions" },
];

function ids(columns: DataTableColumns<Person>): readonly (string | undefined)[] {
	return columns.map((column) => resolveDataTableColumnId(column));
}

function offered(entries: readonly ExportColumn<Person>[]): readonly string[] {
	return entries.map((entry): string => `${entry.id}${entry.inTable ? "" : " (row)"}`);
}

describe("resolveExportColumns", () => {
	it("offers every data column when no keys are given", () => {
		const choice = resolveExportColumns(COLUMNS, []);
		expect(offered(choice.available)).toStrictEqual(["name", "email"]);
		expect(choice.initial).toStrictEqual(["name", "email"]);
	});

	it("offers the same with keys left out altogether", () => {
		expect(resolveExportColumns(COLUMNS, undefined).initial).toStrictEqual(["name", "email"]);
	});

	it("puts the keys first, with a bare id for a key no column shows", () => {
		const choice = resolveExportColumns(COLUMNS, ["email", "joined"]);
		expect(offered(choice.available)).toStrictEqual(["email", "joined (row)", "name"]);
		expect(choice.initial).toStrictEqual(["email", "joined"]);
	});
});

describe("pickExportColumns", () => {
	it("writes the chosen columns in the offered order", () => {
		const choice = resolveExportColumns(COLUMNS, ["email"]);
		expect(ids(pickExportColumns(choice, ["name", "email"]))).toStrictEqual(["email", "name"]);
	});

	it("writes a bare key as a column of that id", () => {
		const choice = resolveExportColumns(COLUMNS, ["joined"]);
		expect(ids(pickExportColumns(choice, ["joined"]))).toStrictEqual(["joined"]);
	});
});
