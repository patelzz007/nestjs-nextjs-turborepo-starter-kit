// @vitest-environment jsdom
// A data table row as a phone card: its title, a subtitle only when there is one, a badge, its fields, and one button
// per row action (destructive ones drawn as such) that runs the action on the row.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { DataTableRowAction } from "@workspace/ui/components/data-table";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DataTableMobileCard } from "../mobile-card";

interface Merchant {
	readonly id: string;
	readonly name: string;
}

const SUNRISE: Merchant = { id: "m-1", name: "Sunrise Café" };

afterEach((): void => {
	cleanup();
});

describe("DataTableMobileCard", () => {
	it("shows the title, subtitle, badge and fields, and runs each action on the row", () => {
		const view = vi.fn<(row: Merchant) => void>();
		const remove = vi.fn<(row: Merchant) => void>();
		const actions: DataTableRowAction<Merchant>[] = [
			{ key: "view", label: "View", description: "Open the merchant", onSelect: view },
			{ key: "delete", label: "Delete", description: "Delete the merchant", tone: "destructive", onSelect: remove },
		];
		render(
			<DataTableMobileCard
				item={SUNRISE}
				title="Sunrise Café"
				subtitle="Kuala Lumpur"
				badge={<span>Active</span>}
				fields={[{ label: "Stores", value: 3 }]}
				actions={actions}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText("Kuala Lumpur")).toBeTruthy();
		expect(screen.getByText("Active")).toBeTruthy();
		expect(screen.getByText("Stores").nextElementSibling?.textContent).toBe("3");

		fireEvent.click(screen.getByRole("button", { name: "View" }));
		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(view).toHaveBeenCalledWith(SUNRISE);
		expect(remove).toHaveBeenCalledWith(SUNRISE);
	});

	it("leaves out an empty subtitle, the badge, the fields and the actions when there are none", () => {
		const { container } = render(<DataTableMobileCard item={SUNRISE} title="Sunrise Café" subtitle="" actions={[]} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("button")).toBeNull();
		expect(container.querySelectorAll(".text-muted-foreground")).toHaveLength(0);
	});
});
