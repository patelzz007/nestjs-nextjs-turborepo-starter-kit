// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessPermissionTree } from "@/contexts/authorization/components/access-permission-tree";
import { buildPermissionTree, type PermissionTreeSource } from "@/contexts/authorization/lib/build-permission-tree";

/** Analytics holds one resource named like it (shown flat); Rewards holds two resources (shown nested). */
const PERMISSIONS: readonly PermissionTreeSource[] = [
	{ id: "perm-analytics-read", action: "READ", resource: "ANALYTICS", description: "See the dashboards.", group: "Analytics" },
	{ id: "perm-reward-read", action: "READ", resource: "REWARD", description: null, group: "Rewards" },
	{ id: "perm-reward-update", action: "UPDATE", resource: "REWARD", description: "", group: "Rewards" },
	{ id: "perm-claim-read", action: "READ", resource: "CLAIM", description: "See who claimed what.", group: "Rewards" },
];

const GROUPS = buildPermissionTree(PERMISSIONS);

afterEach((): void => {
	cleanup();
});

function treeItem(name: RegExp): HTMLElement {
	const trigger = screen.getByRole("button", { name });
	const item = trigger.closest<HTMLElement>('[role="treeitem"]');
	if (item === null) {
		throw new Error(`no tree item holds ${String(name)}`);
	}
	return item;
}

describe("AccessPermissionTree", () => {
	it("says so when there is nothing to show", () => {
		render(<AccessPermissionTree groups={[]} emptyMessage="No effective permissions." />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("No effective permissions.")).toBeTruthy();
		expect(screen.queryByRole("tree")).toBeNull();
	});

	it("falls back to a generic empty message", () => {
		render(<AccessPermissionTree groups={[]} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("No permissions.")).toBeTruthy();
	});

	it("reads as a hierarchy: a group with its own resource lists its actions flat, others nest each resource", () => {
		render(<AccessPermissionTree groups={GROUPS} defaultOpen />, { wrapper: UiKitTestProviders });

		const tree = screen.getByRole("tree", { name: "Permission hierarchy" });
		const analytics = treeItem(/Analytics/u);
		expect(within(analytics).getByText("1 permission")).toBeTruthy();
		expect(within(analytics).getByText("See the dashboards.")).toBeTruthy();
		expect(within(analytics).queryByText("ANALYTICS")).toBeNull();

		const rewards = treeItem(/^Rewards/u);
		expect(within(rewards).getByText("3 permissions")).toBeTruthy();
		expect(within(rewards).getByText("REWARD")).toBeTruthy();
		expect(within(rewards).getByText("CLAIM")).toBeTruthy();
		expect(within(tree).queryAllByRole("checkbox")).toHaveLength(0);
	});

	it("opens a closed group and resource on request", () => {
		render(<AccessPermissionTree groups={GROUPS} />, { wrapper: UiKitTestProviders });

		const rewards = treeItem(/^Rewards/u);
		expect(rewards.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(screen.getByRole("button", { name: /^Rewards/u }));
		expect(rewards.getAttribute("aria-expanded")).toBe("true");

		fireEvent.click(screen.getByRole("button", { name: /CLAIM/u }));
		expect(treeItem(/CLAIM/u).getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByText("See who claimed what.")).toBeTruthy();
	});

	it("grants and revokes with checkboxes, counting what is granted directly and marking what a role gives", () => {
		const onTogglePermission = vi.fn<(permissionId: string, selected: boolean) => void>();
		render(
			<AccessPermissionTree
				groups={GROUPS}
				defaultOpen
				selectable
				selectedPermissionIds={new Set(["perm-reward-read"])}
				inheritedPermissionIds={new Set(["perm-claim-read", "perm-reward-read"])}
				onTogglePermission={onTogglePermission}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByRole("tree", { name: "Direct permission grants" })).toBeTruthy();
		const rewards = treeItem(/^Rewards/u);
		expect(within(rewards).getByText("1 of 3 granted directly")).toBeTruthy();
		expect(within(rewards).getByText("1/3")).toBeTruthy();
		expect(within(treeItem(/REWARD/u)).getByText("1/2")).toBeTruthy();
		// A role's permission is marked only while it is not also granted directly.
		expect(within(treeItem(/CLAIM/u)).getByText("Via role")).toBeTruthy();
		expect(within(treeItem(/REWARD/u)).queryByText("Via role")).toBeNull();
		expect(within(treeItem(/Analytics/u)).getByText("1 permission")).toBeTruthy();

		const [analyticsRead] = within(treeItem(/Analytics/u)).getAllByRole("checkbox");
		if (analyticsRead === undefined) {
			throw new Error("the analytics action has no checkbox");
		}
		fireEvent.click(analyticsRead);
		expect(onTogglePermission).toHaveBeenCalledWith("perm-analytics-read", true);
	});

	it("locks the checkboxes while a change is saving", () => {
		render(<AccessPermissionTree groups={GROUPS} defaultOpen selectable toggleDisabled />, { wrapper: UiKitTestProviders });

		for (const checkbox of screen.getAllByRole("checkbox")) {
			expect(checkbox.getAttribute("aria-disabled") === "true" || checkbox.hasAttribute("disabled") || checkbox.hasAttribute("data-disabled")).toBe(true);
		}
	});
});
