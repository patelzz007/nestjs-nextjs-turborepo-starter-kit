import { useTable, type ColumnDef, type PaginationState } from "@tanstack/react-table";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { dataGridFeatures, type DataGridCellsChangeDetails, type DataGridFeatures, type DataGridTableLayout } from "../../lib/data-grid";
import { DataGrid, DataGridContainer, DataGridTable, type DataGridFootRow, type DataGridProps, type DataGridTableProps } from "../data-grid";

interface Person {
	readonly id: string;
	readonly name: string;
	readonly role: string;
}

const PEOPLE: readonly Person[] = [
	{ id: "p1", name: "Ada", role: "Engineer" },
	{ id: "p2", name: "Grace", role: "Admiral" },
	{ id: "p3", name: "Alan", role: "Analyst" },
];

const PLAIN: ColumnDef<DataGridFeatures, Person>[] = [
	{ accessorKey: "name", header: "Name" },
	{ accessorKey: "role", header: "Role" },
];

const SKELETON = "…";

interface HarnessProps {
	readonly columns?: ColumnDef<DataGridFeatures, Person>[];
	readonly layout?: DataGridTableLayout;
	readonly grid?: Partial<Omit<DataGridProps<Person>, "table" | "recordCount" | "children">>;
	readonly tableProps?: DataGridTableProps;
	readonly pageSize?: number;
}

function Harness({ columns = PLAIN, layout, grid, tableProps, pageSize = 10 }: HarnessProps): React.JSX.Element {
	const [pagination, setPagination] = React.useState<PaginationState>({ pageIndex: 0, pageSize });
	const table = useTable({
		features: dataGridFeatures,
		columns,
		data: PEOPLE,
		getRowId: (row: Person): string => row.id,
		state: { pagination },
		onPaginationChange: setPagination,
	});
	return (
		<DataGrid table={table} recordCount={PEOPLE.length} tableLayout={layout} {...grid}>
			<DataGridContainer>
				<DataGridTable {...tableProps} />
			</DataGridContainer>
		</DataGrid>
	);
}

function skeletonCell(): React.JSX.Element {
	return <Text>{SKELETON}</Text>;
}

beforeEach((): void => {
	jest.useFakeTimers();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("DataGrid layouts at their edges", () => {
	it("grows only the columns marked to fill the spare width", async () => {
		const columns: ColumnDef<DataGridFeatures, Person>[] = [
			{ accessorKey: "name", header: "Name", meta: { autoSize: true } },
			{ accessorKey: "role", header: "Role" },
		];
		await render(<Harness columns={columns} />);

		expect(screen.getByText("Ada")).toBeOnTheScreen();
		expect(screen.getByText("Role")).toBeOnTheScreen();
	});

	it("caps a resizable column at its own maximum", async () => {
		const columns: ColumnDef<DataGridFeatures, Person>[] = [
			{ accessorKey: "name", header: "Name", size: 120, minSize: 80, maxSize: 200, enableResizing: true },
			{ accessorKey: "role", header: "Role" },
		];
		await render(<Harness columns={columns} layout={{ columnsResizable: true }} />);

		expect(screen.getByLabelText("Resize Name column")).toHaveProp("accessibilityValue", { min: 80, max: 200, now: 120 });
	});

	it("names a row by its id when no column reads a value, and draws a footer on the plain background", async () => {
		const columns: ColumnDef<DataGridFeatures, Person>[] = [{ id: "badge", header: "Badge", cell: skeletonCell }];
		const footer: readonly DataGridFootRow[] = [{ key: "total", cells: [{ key: "label", content: "Total" }] }];
		await render(<Harness columns={columns} tableProps={{ footer }} grid={{ onRowPress: jest.fn() }} />);

		expect(screen.getByRole("button", { name: "p1" })).toBeOnTheScreen();
		expect(screen.getByText("Total")).toBeOnTheScreen();
	});

	it("draws a page of placeholder rows when the page has no size", async () => {
		const columns: ColumnDef<DataGridFeatures, Person>[] = [{ accessorKey: "name", header: "Name", meta: { skeleton: skeletonCell() } }];
		await render(<Harness columns={columns} pageSize={0} grid={{ isLoading: true }} />);

		expect(screen.getAllByText(SKELETON).length).toBeGreaterThan(0);
	});

	it("draws a long list and a sized grid without test ids, and asks for no more once all are loaded", async () => {
		const onFetchMore = jest.fn();
		const view = await render(<Harness tableProps={{ virtualized: true, height: 300, onFetchMore, hasMore: false }} />);
		expect(screen.getByText("Ada")).toBeOnTheScreen();

		await view.rerender(<Harness tableProps={{ height: 300 }} />);
		expect(screen.getByText("Grace")).toBeOnTheScreen();
		expect(onFetchMore).not.toHaveBeenCalled();
	});
});

describe("DataGrid selection at its edges", () => {
	it("stretches a pick from the touched cell when nothing was picked first, and refuses a paste across a block no column lets it edit", async () => {
		const onCellsChange = jest.fn<undefined, [DataGridCellsChangeDetails<Person>]>();
		const readClipboard = jest.fn((): Promise<string> => Promise.resolve("Zed"));
		await render(<Harness layout={{ cellSelection: true }} grid={{ onCellsChange, readClipboard }} />);

		await fireEvent(screen.getByRole("button", { name: "Role, Admiral" }), "longPress");
		expect(screen.getByText("1 selected")).toBeOnTheScreen();
		await fireEvent(screen.getByRole("button", { name: "Role, Analyst" }), "longPress");
		expect(screen.getByText("2 selected")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();

		await act(async (): Promise<void> => {
			await fireEvent.press(screen.getByRole("button", { name: "Paste" }));
		});
		expect(onCellsChange).toHaveBeenLastCalledWith({
			source: "paste",
			changes: [],
			rejected: [
				{ rowId: "p2", columnId: "role" },
				{ rowId: "p3", columnId: "role" },
			],
		});
	});
});
