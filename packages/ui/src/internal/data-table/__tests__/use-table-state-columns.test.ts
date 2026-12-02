// @vitest-environment node
// Making caller columns ready for the engine. A multi-select or date-range filter gives its column a filter function
// (local or UTC days), a select filter none. A string header becomes the engine's header with the title kept; a
// non-string header stays; a column's own filter function wins; a group's children are walked. On an editing table a
// `cellEdit` without a control gets the text editor, and every cell gets a loading placeholder.
import type { ColumnDef } from "@tanstack/react-table";
import { describe, expect, it } from "vitest";

import type { TableEngineFeatures } from "../../table-engine/table-engine";
import type { DataTableFilter } from "../props";
import { prepareColumn, readFilteredColumns } from "../use-table-state";

interface Row {
	readonly name: string;
	readonly status: string;
	readonly created: number;
}

type Column = ColumnDef<TableEngineFeatures, Row>;

const FILTERS: readonly DataTableFilter[] = [
	{ kind: "select", column: "plain", label: "Plain", options: [] },
	{ kind: "multi-select", column: "status", label: "Status", options: [] },
	{ kind: "date-range", column: "created", label: "Created" },
	{ kind: "date-range", column: "due", label: "Due", zone: "utc" },
];

function ownFilter(): boolean {
	return true;
}

describe("readFilteredColumns", () => {
	it("maps multi-select and date-range filters to their kinds, and skips a select", () => {
		expect([...readFilteredColumns(FILTERS)]).toEqual([
			["status", "multi-select"],
			["created", "date-range-local"],
			["due", "date-range-utc"],
		]);
	});
});

describe("prepareColumn", () => {
	const filtered = readFilteredColumns(FILTERS);

	it("turns a string header into the engine's, keeping its title and giving a filtered column its filter function", () => {
		const prepared = prepareColumn<Row>({ accessorKey: "status", header: "Status" }, filtered, false);
		expect(prepared.id).toBe("status");
		expect(prepared.header).not.toBe("Status");
		expect(prepared.meta?.headerTitle).toBe("Status");
		expect(prepared.meta?.skeleton).toBeDefined();
		expect(prepared.filterFn).toBeDefined();
	});

	it("keeps a non-string header, a column's own filter function, and an explicit header title", () => {
		const header = (): string => "Custom";
		const prepared = prepareColumn<Row>({ accessorKey: "status", header, filterFn: ownFilter, meta: { headerTitle: "Own" } }, filtered, false);
		expect(prepared.header).toBe(header);
		expect(prepared.filterFn).toBe(ownFilter);

		const titled = prepareColumn<Row>({ id: "named", header: "Named", meta: { headerTitle: "Kept" } }, filtered, false);
		expect(titled.meta?.headerTitle).toBe("Kept");
	});

	it("names a computed column with neither id nor key by its header", () => {
		const computed = prepareColumn<Row>({ accessorFn: (row: Row): string => row.name.toUpperCase(), header: "Shouted" }, filtered, false);
		expect(computed.id).toBe("Shouted");
	});

	it("walks a group's children, and gives an editing table's bare cellEdit the text editor", () => {
		const group: Column = {
			id: "who",
			header: "Who",
			columns: [
				{ accessorKey: "name", header: "Name", meta: { cellEdit: {} } },
				{ accessorKey: "created", header: "Created", meta: { cellEdit: { control: "textarea" } } },
			],
		};
		const prepared = prepareColumn<Row>(group, filtered, true);
		expect(prepared.header).toBe("Who");
		const children = "columns" in prepared ? prepared.columns : [];
		const [name, created] = children;
		expect(name?.meta?.cellEdit?.control).toBe("text");
		expect(created?.meta?.cellEdit?.control).toBe("textarea");
		expect(created?.filterFn).toBeDefined();

		const notEditing = prepareColumn<Row>({ accessorKey: "name", header: "Name", meta: { cellEdit: {} } }, filtered, false);
		expect(notEditing.meta?.cellEdit?.control).toBeUndefined();
	});
});
