// @vitest-environment jsdom
// A leaf row of the access hierarchy: indented by its depth, in monospace for codes, with its description only when
// there is one, and a Remove button only when it can be removed.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessHierarchyRow } from "../access-hierarchy";

afterEach((): void => {
	cleanup();
});

describe("AccessHierarchyRow", () => {
	it("indents a nested code row, describes it, and removes it", () => {
		const onRemove = vi.fn<() => void>();
		const { container } = render(<AccessHierarchyRow label="READ:USER" description="Read users" mono depth={2} onRemove={onRemove} />, { wrapper: UiKitTestProviders });

		const [row] = container.children;
		expect(row?.getAttribute("style")).toContain("padding-left: 2.5rem");
		expect(screen.getByText("READ:USER").className).toContain("font-mono");
		expect(screen.getByText("Read users")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		expect(onRemove).toHaveBeenCalledTimes(1);
	});

	it("leaves a top-level plain row unindented, undescribed and fixed", () => {
		const { container } = render(
			<>
				<AccessHierarchyRow label="Admin" description="" />
				<AccessHierarchyRow label="Viewer" description={null} />
			</>,
			{ wrapper: UiKitTestProviders },
		);

		const [first] = container.children;
		expect(first?.getAttribute("style") ?? "").not.toContain("padding-left");
		expect(screen.getByText("Admin").className).not.toContain("font-mono");
		expect(screen.getByText("Admin").nextElementSibling).toBeNull();
		expect(screen.getByText("Viewer").nextElementSibling).toBeNull();
		expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
	});
});
