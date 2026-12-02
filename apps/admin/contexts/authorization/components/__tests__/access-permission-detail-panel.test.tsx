// @vitest-environment jsdom
// The permission inspector on its own: the other actions on the same resource as buttons (the current one a plain
// badge), and no "Other actions" section when it is given none.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessPermissionDetailPanel, type AccessPermissionDetailItem } from "@/contexts/authorization/components/access-permission-detail-panel";

const PERMISSION: AccessPermissionDetailItem = {
	id: "0193f2c4-0000-7000-8000-0000000000a1",
	action: "READ",
	resource: "REWARD",
	description: "See rewards",
	group: "Rewards",
	isSystem: true,
};

afterEach((): void => {
	cleanup();
});

describe("AccessPermissionDetailPanel", () => {
	it("offers the other actions on the resource as buttons, and shows the current one as a badge", () => {
		const onSelect = vi.fn<(action: string) => void>();
		render(<AccessPermissionDetailPanel permission={PERMISSION} relatedActions={["READ", "UPDATE"]} totalCount={2} visibleCount={2} onSelectRelatedAction={onSelect} />);

		expect(screen.queryByRole("button", { name: "READ" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "UPDATE" }));

		expect(onSelect).toHaveBeenCalledWith("UPDATE");
	});

	it("leaves out the other actions section when there are none", () => {
		render(<AccessPermissionDetailPanel permission={PERMISSION} relatedActions={[]} totalCount={1} visibleCount={1} onSelectRelatedAction={vi.fn()} />);

		expect(screen.queryByText(/Other actions on/u)).toBeNull();
	});
});
