// @vitest-environment jsdom
// `/users/[id]`: a skeleton while the user loads, a way back to the list when it cannot be loaded, and the person's
// header with every panel once it is. The panels are probes: each has its own suite.
import { cleanup, render, screen } from "@testing-library/react";
import type { AdminUserDetail } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import UserDetailView from "../user-detail";

const USER_ID = "0199a1b2-0000-7000-8000-000000000001";

/** What the view reads of the user itself. */
type ShownUser = Pick<AdminUserDetail, "id" | "fullName" | "email" | "twoFactorEnabled">;

interface UserQueryState {
	isLoading: boolean;
	isError: boolean;
	user: ShownUser | undefined;
}

const query = vi.hoisted((): UserQueryState => ({ isLoading: false, isError: false, user: undefined }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			auth: {
				adminUserDetail: {
					useQuery: (): object => ({ isLoading: query.isLoading, isError: query.isError, data: query.user === undefined ? undefined : { data: query.user } }),
				},
			},
		},
	}),
}));

function panel(name: string): () => React.JSX.Element {
	return (): React.JSX.Element => <section aria-label={name} />;
}

vi.mock("@/contexts/authorization", () => ({ UserAccessPanel: panel("Access") }));
vi.mock("@/contexts/tiers", () => ({ UserTierCard: panel("Tier") }));
vi.mock("@/components/impersonation/impersonate-user-button", () => ({ ImpersonateUserButton: panel("Impersonate") }));
vi.mock("@/contexts/identity/components/users/user-ban-panel", () => ({ UserBanPanel: panel("Ban") }));
vi.mock("@/contexts/identity/components/users/user-erasure-panel", () => ({ UserErasurePanel: panel("Erasure") }));
vi.mock("@/contexts/identity/components/users/user-mfa-recovery-panel", () => ({ UserMfaRecoveryPanel: panel("MFA recovery") }));
vi.mock("@/contexts/identity/components/users/user-profile-overview", () => ({ UserProfileOverview: panel("Profile") }));
vi.mock("@/components/common/detail-breadcrumb", () => ({
	DetailBreadcrumb: ({ label }: { readonly label: string | undefined }): React.JSX.Element => <nav aria-label="Breadcrumb">{label ?? "…"}</nav>,
}));

/** The fields the view itself reads; the panels that read the rest are probes. */
function adminUser(): ShownUser {
	return { id: USER_ID, fullName: "Ada Lovelace", email: "ada@example.com", twoFactorEnabled: false };
}

afterEach((): void => {
	cleanup();
	query.isLoading = false;
	query.isError = false;
	query.user = undefined;
});

describe("UserDetailView", () => {
	it("draws a skeleton while the user loads", () => {
		query.isLoading = true;
		const { container } = render(<UserDetailView userId={USER_ID} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
		expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();
	});

	it("offers the way back to the list when the user cannot be loaded", () => {
		query.isError = true;
		render(<UserDetailView userId={USER_ID} />, { wrapper: UiKitTestProviders });

		expect(screen.getByText(/Failed to load user/u)).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to users" })).toBeTruthy();
	});

	it("names the person and lays out every panel once loaded", () => {
		query.user = adminUser();
		render(<UserDetailView userId={USER_ID} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("heading", { level: 1, name: "Ada Lovelace" })).toBeTruthy();
		expect(screen.getByRole("navigation", { name: "Breadcrumb" }).textContent).toBe("Ada Lovelace");
		for (const name of ["Profile", "Tier", "Ban", "Erasure", "MFA recovery", "Access", "Impersonate"]) {
			expect(screen.getByRole("region", { name })).toBeTruthy();
		}
	});
});
