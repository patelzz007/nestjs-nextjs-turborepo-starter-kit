// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { PermissionTreeGroupNode } from "@/contexts/authorization/lib/build-permission-tree";

import { AccessPermissionExplorerTree } from "../access-permission-explorer-tree";

afterEach((): void => {
	cleanup();
});

// "Users" / "user" are redundant labels, so that group is shown flat (group → action);
// "Billing" keeps its resources (group → resource → action).
const GROUPS: readonly PermissionTreeGroupNode[] = [
	{
		group: "Users",
		resources: [
			{
				resource: "user",
				permissions: [
					{ id: "p1", action: "READ", resource: "user", description: "Read a user", isSystem: true },
					{ id: "p2", action: "DELETE", resource: "user", description: "Delete a user", isSystem: false },
				],
			},
		],
	},
	{
		group: "Billing",
		resources: [
			{ resource: "invoice", permissions: [{ id: "p3", action: "LIST", resource: "invoice", description: null, isSystem: false }] },
			{ resource: "refund", permissions: [{ id: "p4", action: "CREATE", resource: "refund", description: "Issue a refund", isSystem: false }] },
		],
	},
];

function rowNames(): string[] {
	return screen.getAllByRole("treeitem").map((row) => row.textContent);
}

describe("AccessPermissionExplorerTree", () => {
	it("starts collapsed, showing each group with its permission count", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} />);
		expect(screen.getByRole("tree", { name: "Permission catalog" })).toBeTruthy();
		expect(rowNames()).toEqual(["Users2", "Billing2"]);
	});

	it("opens every branch with expand all and closes them with collapse all", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} />);
		fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
		expect(rowNames()).toEqual(["Users2", "READ", "DELETE", "Billing2", "invoice1", "LIST", "refund1", "CREATE"]);
		fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
		expect(rowNames()).toEqual(["Users2", "Billing2"]);
	});

	it("starts expanded with defaultOpen", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} defaultOpen />);
		expect(rowNames()).toHaveLength(8);
	});

	it("filters by search and opens the branches that still match", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} />);
		fireEvent.change(screen.getByRole("textbox", { name: "Search permissions" }), { target: { value: "refund" } });
		expect(rowNames()).toEqual(["Billing1", "refund1", "CREATE"]);
	});

	it("explains an empty search instead of rendering an empty tree", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} />);
		fireEvent.change(screen.getByRole("textbox", { name: "Search permissions" }), { target: { value: "nothing-matches" } });
		expect(screen.queryByRole("tree")).toBeNull();
		expect(screen.getByText("No permissions match your search.")).toBeTruthy();
	});

	it("shows an action's details when its row is selected, and ignores folder rows", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} defaultOpen />);
		fireEvent.click(screen.getByRole("treeitem", { name: "Billing" }));
		expect(screen.getByText("Select a permission")).toBeTruthy();
		fireEvent.click(screen.getByRole("treeitem", { name: "DELETE" }));
		expect(screen.queryByText("Select a permission")).toBeNull();
		expect(screen.getByText("Delete a user")).toBeTruthy();
	});

	it("moves to a related action on the same resource, and draws an action the catalog does not know plainly", (): void => {
		const withCustom: readonly PermissionTreeGroupNode[] = [
			...GROUPS,
			{
				group: "Labs",
				resources: [{ resource: "experiment", permissions: [{ id: "p5", action: "LAUNCH_ROCKET", resource: "experiment", description: "", isSystem: true }] }],
			},
		];
		render(<AccessPermissionExplorerTree groups={withCustom} defaultOpen />);
		fireEvent.click(screen.getByRole("treeitem", { name: "DELETE" }));
		fireEvent.click(screen.getByRole("button", { name: "READ" }));
		expect(screen.getByText("Read a user")).toBeTruthy();

		fireEvent.click(screen.getByRole("treeitem", { name: "LAUNCH_ROCKET" }));
		expect(screen.getByText("No custom description has been added for this permission.")).toBeTruthy();
	});

	it("finds a related action on a later resource, and lists several related actions in order", (): void => {
		const wide: readonly PermissionTreeGroupNode[] = [
			...GROUPS,
			{
				group: "Shipping",
				resources: [
					{
						resource: "parcel",
						permissions: [
							{ id: "s1", action: "UPDATE", resource: "parcel", description: "Update a parcel", isSystem: false },
							{ id: "s2", action: "CREATE", resource: "parcel", description: "Create a parcel", isSystem: false },
							{ id: "s3", action: "DELETE", resource: "parcel", description: "Delete a parcel", isSystem: false },
						],
					},
				],
			},
		];
		render(<AccessPermissionExplorerTree groups={wide} defaultOpen />);
		fireEvent.click(screen.getByRole("treeitem", { name: "UPDATE" }));
		const related = screen.getAllByRole("button").map((button) => button.textContent);
		expect(related.indexOf("CREATE")).toBeLessThan(related.indexOf("DELETE"));
		fireEvent.click(screen.getByRole("button", { name: "DELETE" }));
		expect(screen.getByText("Delete a parcel")).toBeTruthy();
	});

	it("finds a related action on the same resource listed under another group", (): void => {
		// "invoice" sits under Billing (LIST) and under Finance (REFUND): REFUND is related to LIST, but only Finance has it.
		const shared: readonly PermissionTreeGroupNode[] = [
			...GROUPS,
			{
				group: "Finance",
				resources: [{ resource: "invoice", permissions: [{ id: "f1", action: "REFUND", resource: "invoice", description: "Refund an invoice", isSystem: false }] }],
			},
		];
		render(<AccessPermissionExplorerTree groups={shared} defaultOpen />);
		fireEvent.click(screen.getByRole("treeitem", { name: "LIST" }));
		fireEvent.click(screen.getByRole("button", { name: "REFUND" }));

		expect(screen.getByText("Refund an invoice")).toBeTruthy();
	});

	it("clears the search from its button", (): void => {
		render(<AccessPermissionExplorerTree groups={GROUPS} />);
		fireEvent.change(screen.getByRole("textbox", { name: "Search permissions" }), { target: { value: "refund" } });
		fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
		expect(screen.getByRole("textbox", { name: "Search permissions" })).toHaveProperty("value", "");
		// A blank search shows every group again and leaves the branches the last search opened as they are.
		fireEvent.change(screen.getByRole("textbox", { name: "Search permissions" }), { target: { value: "   " } });
		expect(rowNames()).toEqual(["Users2", "Billing2", "invoice1", "refund1", "CREATE"]);
	});

	it("renders the empty message when there are no permissions at all", (): void => {
		render(<AccessPermissionExplorerTree groups={[]} emptyMessage="Nothing here." />);
		expect(screen.getByText("Nothing here.")).toBeTruthy();
	});
});
