// @vitest-environment jsdom
// The profile's "Your access" card: each role with its description (when it has one), the permission and area counts
// in the singular or plural, the areas as badges, and a plain line when the admin has no roles.
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { ProfileAccessPanel } from "../profile-access-panel";

afterEach((): void => {
	cleanup();
});

describe("ProfileAccessPanel", () => {
	it("lists each role, with a description only where it has one, and the areas as badges", () => {
		render(
			<ProfileAccessPanel
				roles={[
					{ id: "r-1", name: "Support", description: "Helps customers." },
					{ id: "r-2", name: "Auditor", description: null },
				]}
				access={{ permissionCount: 12, areas: ["Catalog", "Users"] }}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByText("Helps customers.")).toBeTruthy();
		expect(screen.getByText("Auditor").nextElementSibling).toBeNull();
		expect(screen.getByText(/permissions across/u).textContent).toBe("12 permissions across 2 areas");
		expect(screen.getByRole("list", { name: "Areas you can work in" }).textContent).toBe("CatalogUsers");
	});

	it("says there are no roles yet, and counts one permission in one area in the singular", () => {
		render(<ProfileAccessPanel roles={[]} access={{ permissionCount: 1, areas: ["Catalog"] }} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("You have no roles yet.")).toBeTruthy();
		expect(screen.getByText(/permission across/u).textContent).toBe("1 permission across 1 area");
	});

	it("shows no area badges when the permissions cover no area", () => {
		render(<ProfileAccessPanel roles={[]} access={{ permissionCount: 0, areas: [] }} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("list", { name: "Areas you can work in" })).toBeNull();
	});
});
