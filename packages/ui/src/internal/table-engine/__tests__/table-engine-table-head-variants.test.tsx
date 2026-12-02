// @vitest-environment jsdom
// The header cells under the layouts that style them. A group header without column dividers draws its own rule
// (below a bordered header, a pixel lower); with dividers it borders itself. A banded header cell sizes its band for a
// bordered or a plain header.
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures, TableEngineTableLayout } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

const GROUPED: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", size: 160 },
	{
		id: "contact",
		header: "Contact",
		columns: [
			{ accessorKey: "email", header: "Email", size: 200 },
			{ accessorKey: "age", header: "Age", size: 80 },
		],
	},
	{
		id: "work",
		header: "Work",
		columns: [{ accessorKey: "role", header: "Role", size: 120 }],
	},
];

function renderHead(tableLayout: TableEngineTableLayout, tableOptions: TableEngineTestTableOptions = {}): void {
	render(
		<TableEngineTestHarness columns={GROUPED} tableLayout={tableLayout} tableOptions={tableOptions}>
			<TableEngineTable />
		</TableEngineTestHarness>,
	);
}

function groupRule(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=table-engine-table-head-group-rule]");
}

describe("header cell variants", () => {
	it("draws a group's own rule without dividers, a pixel lower under a bordered header", (): void => {
		renderHead({ headerBorder: true });
		expect(groupRule()?.className).toContain("-bottom-px");
		cleanup();

		renderHead({ headerBorder: false });
		expect(groupRule()?.className).toContain("bottom-0");
	});

	it("lets a group border itself when the columns have dividers", (): void => {
		renderHead({ cellBorder: true, headerBorder: true });
		expect(groupRule()).toBeNull();
		const contact = [...document.querySelectorAll<HTMLElement>("thead th")].find((cell: HTMLElement): boolean => cell.textContent.startsWith("Contact"));
		expect(contact?.className).toContain("border-b");
	});
});
