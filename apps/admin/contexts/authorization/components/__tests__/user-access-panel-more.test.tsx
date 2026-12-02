// @vitest-environment jsdom
// More of the user access panel. A permission the user has only through a role is marked as coming from a role, and
// ticking a catalog permission grants it directly. Run check sends the checker's form. A user with no roles says so;
// a catalog that failed to load says so; a catalog longer than one page gets a pager.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { AdminUserDetailSchema, PERMISSION, type AdminUserDetail, type CapabilitySlug } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as IdentityModule from "@workspace/client/lib/contexts/identity";
import { UserAccessPanel } from "@/contexts/authorization/components/user-access-panel";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

interface MutationStub {
	readonly mutate: (input: object) => void;
	readonly isPending: boolean;
}

interface ListPageStub {
	readonly data: { readonly data: readonly object[]; readonly meta: object } | undefined;
	readonly isError: boolean;
	readonly isFetching: boolean;
	readonly isPlaceholderData: boolean;
}

/** What a test changes about the stubbed permission catalog. */
interface CatalogShape {
	failed: boolean;
	/** The catalog's server-side total: more than its rows means another page. */
	total: number;
}

const catalog = vi.hoisted((): CatalogShape => ({ failed: false, total: 2 }));
const { mutateMock } = vi.hoisted(() => ({ mutateMock: vi.fn<(input: object) => void>() }));

vi.mock("next/navigation", () => ({
	useRouter: (): { readonly push: () => void; readonly replace: () => void } => ({ push: () => undefined, replace: () => undefined }),
	usePathname: (): string => "/users/user-1",
}));

vi.mock("@workspace/client/lib/contexts/identity", async (importOriginal) => {
	const actual = await importOriginal<typeof IdentityModule>();
	const mutation = { useMutation: (): MutationStub => ({ mutate: mutateMock, isPending: false }) };
	function page(rows: readonly object[], total: number, enabled: boolean): ListPageStub["data"] {
		return enabled
			? {
					data: rows,
					meta: {
						correlationId: "corr-1",
						timestamp: 1_792_368_000_000,
						page: 1,
						limit: 100,
						total,
						totalPages: Math.ceil(total / 100),
						hasNext: total > rows.length,
						hasPrevious: false,
						nextCursor: null,
					},
				}
			: undefined;
	}
	const permissions = [
		{ id: "perm-geo-read", action: "READ", resource: "GEO", description: "Read geo", group: null, isSystem: true },
		{ id: "perm-geo-update", action: "UPDATE", resource: "GEO", description: "Update geo", group: null, isSystem: true },
	];
	return {
		...actual,
		useAuth: (): object => ({
			api: {
				admin: {
					roles: {
						list: {
							useQuery: (_input: object, options: { readonly enabled: boolean }): ListPageStub => ({
								data: page([], 0, options.enabled),
								isError: false,
								isFetching: false,
								isPlaceholderData: false,
							}),
						},
						userAssign: mutation,
						userRemove: mutation,
					},
					permissions: {
						list: {
							useQuery: (_input: object, options: { readonly enabled: boolean }): ListPageStub => ({
								data: catalog.failed ? undefined : page(permissions, catalog.total, options.enabled),
								isError: catalog.failed,
								isFetching: false,
								isPlaceholderData: false,
							}),
						},
						userGrant: mutation,
						userRevoke: mutation,
						check: mutation,
					},
				},
			},
		}),
	};
});

/** Has GEO read directly, and GEO update only through the Editor role. */
const USER: AdminUserDetail = AdminUserDetailSchema.parse({
	// A real UUID: the checker's form only sends a well-formed user id.
	id: "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b",
	email: "jane@example.com",
	fullName: "Jane Doe",
	isActive: true,
	isSuperAdmin: false,
	isEmailVerified: true,
	twoFactorEnabled: false,
	hasAdminAccess: true,
	tokenVersion: 1,
	roles: [{ id: "role-editor", name: "Editor", description: null }],
	permissions: [
		{ id: "perm-geo-read", action: "READ", resource: "GEO", description: "Read geo", group: null },
		{ id: "perm-geo-update", action: "UPDATE", resource: "GEO", description: "Update geo", group: null },
	],
	failedLoginAttempts: 0,
	lockedUntil: null,
	directPermissionIds: ["perm-geo-read"],
	createdAt: 1_786_300_000_000,
	updatedAt: 1_786_300_000_000,
	isDeleted: false,
	deletedAt: null,
	signupReferrer: null,
	signupReferralStatus: null,
	ban: null,
});
const MANAGE_ALL: readonly CapabilitySlug[] = [
	PERMISSION.ROLE.UPDATE,
	PERMISSION.ROLE.LIST,
	PERMISSION.PERMISSION.UPDATE,
	PERMISSION.PERMISSION.LIST,
	PERMISSION.PERMISSION.READ,
];
/** More permissions than one catalog page holds. */
const LONG_CATALOG_TOTAL = 150;

function renderPanel(user: AdminUserDetail): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={MANAGE_ALL} namespace="platform">
				<UserAccessPanel userId={user.id} user={user} />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

async function openGeoGrants(): Promise<HTMLElement> {
	fireEvent.click(screen.getByRole("tab", { name: /^Direct Permission Grants/u }));
	const tree = await screen.findByRole("tabpanel");
	fireEvent.click(within(tree).getByRole("button", { name: /^Uncategorized/u }));
	fireEvent.click(await within(tree).findByRole("button", { name: /^GEO/u }));
	return tree;
}

beforeEach((): void => {
	catalog.failed = false;
	catalog.total = 2;
});

afterEach((): void => {
	cleanup();
	mutateMock.mockReset();
});

describe("UserAccessPanel grants and checks", () => {
	installJsdomUiShims();

	it("marks a permission held through a role, and grants a ticked one directly", async () => {
		renderPanel(USER);
		const tree = await openGeoGrants();
		expect(within(tree).getAllByText(/via role/iu).length).toBeGreaterThan(0);

		const boxes = await within(tree).findAllByRole("checkbox");
		const unticked = boxes.find((box) => box.getAttribute("aria-checked") === "false" || box.getAttribute("data-state") === "unchecked");
		fireEvent.click(unticked ?? tree);
		expect(mutateMock).toHaveBeenLastCalledWith({ userId: USER.id, permissionId: "perm-geo-update" });
	});

	it("runs the permission check from the checker's form", async () => {
		renderPanel(USER);
		fireEvent.click(screen.getByRole("button", { name: "Run check" }));
		await waitFor((): void => {
			expect(mutateMock).toHaveBeenCalledWith(expect.objectContaining({ userId: USER.id }));
		});
	});

	it("says when the user has no roles", () => {
		renderPanel({ ...USER, roles: [] });
		expect(screen.getByText("No roles assigned.")).toBeTruthy();
	});

	it("says when the permission catalog failed to load", () => {
		catalog.failed = true;
		renderPanel(USER);
		expect(screen.getByText(/Could not load the permission catalog/u)).toBeTruthy();
	});

	it("pages a catalog longer than one page", async () => {
		catalog.total = LONG_CATALOG_TOTAL;
		renderPanel(USER);
		const tree = await openGeoGrants();
		expect(within(tree).getByRole("button", { name: /^Next/u }).hasAttribute("disabled")).toBe(false);
	});
});
