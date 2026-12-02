// @vitest-environment jsdom
// The access control page's remaining states: a role's description and inactive badge, a pager once a list spans
// several pages, a permission catalog that failed to load, and a permission check's answer.
import { act, cleanup, render, screen } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { epochMs, PERMISSION, type ApiPaginatedMeta, type CapabilitySlug, type CheckPermissionResponse, type RoleListItem } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AccessControlPanel from "../access-control-panel";

/** How each catalog list answers, and the check mutation's success handler as the panel registered it. */
interface PanelState {
	permissionsFailed: boolean;
	totalPages: number;
	onCheckSuccess: ((response: { readonly data: CheckPermissionResponse }) => void) | undefined;
}

const state = vi.hoisted((): PanelState => ({ permissionsFailed: false, totalPages: 1, onCheckSuccess: undefined }));

const ROLES: readonly RoleListItem[] = [{ id: "role-retired", name: "Auditor", description: "Read-only access for audits.", isActive: false, kind: "PLATFORM" }];

function pageMeta(): ApiPaginatedMeta {
	return {
		correlationId: "corr-access",
		timestamp: epochMs(1_792_368_000_000),
		page: 1,
		limit: 20,
		total: 1,
		totalPages: state.totalPages,
		hasNext: state.totalPages > 1,
		hasPrevious: false,
		nextCursor: null,
	};
}

vi.mock("next/navigation", () => ({
	useRouter: (): object => ({ push: (): void => undefined, replace: (): void => undefined }),
	usePathname: (): string => "/settings/access",
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			admin: {
				roles: {
					list: { useQuery: (): object => ({ data: { data: ROLES, meta: pageMeta() }, isError: false, isLoading: false, isPlaceholderData: false }) },
				},
				permissions: {
					list: {
						useQuery: (): object =>
							state.permissionsFailed
								? { data: undefined, isError: true, isLoading: false, isPlaceholderData: false }
								: { data: { data: [], meta: pageMeta() }, isError: false, isLoading: false, isPlaceholderData: false },
					},
					check: {
						useMutation: ({ onSuccess }: { readonly onSuccess: (response: { readonly data: CheckPermissionResponse }) => void }): object => {
							state.onCheckSuccess = onSuccess;
							return { mutate: vi.fn(), isPending: false };
						},
					},
				},
			},
		},
	}),
}));

function renderPanel(capabilities: readonly CapabilitySlug[]): void {
	render(
		<SessionAbilityProvider capabilities={capabilities} namespace="platform">
			<AccessControlPanel />
		</SessionAbilityProvider>,
		{ wrapper: ClientTestProviders },
	);
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/settings/access");
	state.permissionsFailed = false;
	state.totalPages = 1;
	state.onCheckSuccess = undefined;
});

afterEach((): void => {
	cleanup();
});

describe("AccessControlPanel roles tab", () => {
	it("shows a role's description and marks it inactive", () => {
		renderPanel([PERMISSION.ROLE.LIST]);

		expect(screen.getByText("Read-only access for audits.")).toBeTruthy();
		expect(screen.getByText("Inactive")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /next/iu })).toBeNull();
	});

	it("pages the roles once they span several pages", () => {
		state.totalPages = 3;
		renderPanel([PERMISSION.ROLE.LIST]);

		expect(screen.getByRole("button", { name: /next/iu })).toBeTruthy();
	});
});

describe("AccessControlPanel permissions tab", () => {
	it("says the catalog could not be loaded", () => {
		state.permissionsFailed = true;
		renderPanel([PERMISSION.PERMISSION.LIST]);

		expect(screen.getByText("Could not load the permission catalog. Check LIST:PERMISSION permission and refresh.")).toBeTruthy();
	});

	it("pages the permissions once they span several pages", async () => {
		state.totalPages = 3;
		renderPanel([PERMISSION.PERMISSION.LIST]);

		expect(await screen.findByRole("button", { name: /next/iu })).toBeTruthy();
	});
});

describe("AccessControlPanel permission checker", () => {
	it("shows the check's answer once the server replies", () => {
		renderPanel([PERMISSION.PERMISSION.READ]);
		expect(screen.queryByText("Allowed")).toBeNull();

		act((): void => {
			state.onCheckSuccess?.({ data: { allowed: true, grants: [] } });
		});

		expect(screen.getByText("Allowed")).toBeTruthy();
		expect(screen.getByText("No matching grants.")).toBeTruthy();
	});
});
