// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { AdminUserDetailSchema, PERMISSION, type CapabilitySlug, type CheckPermissionResponse } from "@workspace/shared";
import * as React from "react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { toastMessage } from "@workspace/ui/components/toast";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as IdentityModule from "@workspace/client/lib/contexts/identity";
import { UserAccessPanel } from "@/contexts/authorization/components/user-access-panel";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

interface MutationStub {
	readonly mutate: () => void;
	readonly isPending: boolean;
}

interface MutationOptionsStub {
	readonly onError?: (error: Error) => void;
	/** The check's answer for the permission checker; the other mutations take none. */
	readonly onSuccess?: (response?: { readonly data: CheckPermissionResponse }) => Promise<void> | void;
}

interface MutationHookStub {
	readonly useMutation: (options: MutationOptionsStub) => MutationStub;
}

/** A page of a list, as `useQuery` returns it. */
interface ListPageStub {
	readonly data: { readonly data: readonly object[]; readonly meta: object } | undefined;
	readonly isError: boolean;
	readonly isFetching: boolean;
	readonly isPlaceholderData: boolean;
}

interface ListHookStub {
	readonly useQuery: (input: object, options: { readonly enabled: boolean }) => ListPageStub;
}

interface AuthStub {
	readonly api: {
		readonly admin: {
			readonly roles: { readonly list: ListHookStub; readonly userAssign: MutationHookStub; readonly userRemove: MutationHookStub };
			readonly permissions: { readonly list: ListHookStub; readonly userGrant: MutationHookStub; readonly userRevoke: MutationHookStub; readonly check: MutationHookStub };
		};
	};
}

const { mutateMock, mutationOptions, listCalls } = vi.hoisted(() => {
	const options: MutationOptionsStub[] = [];
	const calls: { resource: string; input: object; enabled: boolean }[] = [];
	return { mutateMock: vi.fn<() => void>(), mutationOptions: options, listCalls: calls };
});

// The real picker (its role search is asserted below), plus a button standing in for a pick from its list.
vi.mock("@/contexts/authorization/components/role-picker", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/contexts/authorization/components/role-picker")>();
	function PickerWithShortcut(props: React.ComponentProps<typeof actual.RolePicker>): React.JSX.Element {
		const { onChange } = props;
		const pickViewer = React.useCallback((): void => {
			onChange("role-viewer");
		}, [onChange]);
		return (
			<>
				<actual.RolePicker {...props} />
				<button type="button" onClick={pickViewer}>
					Pick Viewer
				</button>
			</>
		);
	}
	return { ...actual, RolePicker: PickerWithShortcut };
});

vi.mock("next/navigation", () => ({
	useRouter: (): { readonly push: () => void; readonly replace: () => void } => ({ push: () => undefined, replace: () => undefined }),
	usePathname: (): string => "/users/user-1",
}));

vi.mock("@workspace/client/lib/contexts/identity", async (importOriginal) => {
	// The real session helpers (invalidateSessionAuth) with a stubbed useAuth.
	const actual = await importOriginal<typeof IdentityModule>();
	const mutation: MutationHookStub = {
		useMutation: (options: MutationOptionsStub) => {
			mutationOptions.push(options);
			return { mutate: mutateMock, isPending: false };
		},
	};
	/** One page holding every row: `total` = the rows, no next page. */
	function listOf(resource: string, rows: readonly object[]): ListHookStub {
		return {
			useQuery: (input: object, options: { readonly enabled: boolean }): ListPageStub => {
				listCalls.push({ resource, input, enabled: options.enabled });
				return {
					data: options.enabled
						? {
								data: rows,
								meta: {
									correlationId: "corr-1",
									timestamp: 1_792_368_000_000,
									page: 1,
									limit: 20,
									total: rows.length,
									totalPages: 1,
									hasNext: false,
									hasPrevious: false,
									nextCursor: null,
								},
							}
						: undefined,
					isError: false,
					isFetching: false,
					isPlaceholderData: false,
				};
			},
		};
	}
	const auth: AuthStub = {
		api: {
			admin: {
				roles: {
					list: listOf("roles", [
						{ id: "role-viewer", name: "Viewer", description: null, isActive: true, parentId: null, kind: "PLATFORM" },
						// A tenant-role template is never offered for assignment to staff (ADR 067).
						{ id: "role-cashier-template", name: "Cashier", description: null, isActive: true, parentId: null, kind: "TEMPLATE" },
					]),
					userAssign: mutation,
					userRemove: mutation,
				},
				permissions: {
					list: listOf("permissions", [{ id: "perm-geo-read", action: "READ", resource: "GEO", description: "Read geo", group: null, isSystem: true }]),
					userGrant: mutation,
					userRevoke: mutation,
					check: mutation,
				},
			},
		},
	};
	return { ...actual, useAuth: (): AuthStub => auth };
});

const USER = AdminUserDetailSchema.parse({
	id: "user-1",
	email: "jane@example.com",
	fullName: "Jane Doe",
	isActive: true,
	isSuperAdmin: false,
	isEmailVerified: true,
	twoFactorEnabled: false,
	hasAdminAccess: true,
	tokenVersion: 1,
	roles: [{ id: "role-editor", name: "Editor", description: null }],
	permissions: [{ id: "perm-geo-read", action: "READ", resource: "GEO", description: "Read geo", group: null }],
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

function renderPanel(capabilities: readonly CapabilitySlug[], queryClient: QueryClient = new QueryClient()): void {
	render(
		<QueryClientProvider client={queryClient}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<UserAccessPanel userId={USER.id} user={USER} />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.restoreAllMocks();
	mutationOptions.length = 0;
	listCalls.length = 0;
});

describe("UserAccessPanel authorization", () => {
	it("shows role management and the checker with role.update + permission.update + permission.read", () => {
		renderPanel([PERMISSION.ROLE.UPDATE, PERMISSION.PERMISSION.UPDATE, PERMISSION.PERMISSION.READ]);

		expect(screen.getByRole("button", { name: "Assign role" })).toBeDefined();
		expect(screen.getByRole("button", { name: "Remove" })).toBeDefined();
		expect(screen.getByText("Permission checker")).toBeDefined();
		expect(screen.queryByRole("note")).toBeNull();
	});

	it("needs the exact update permission: reading or listing roles never lets an admin assign one", () => {
		renderPanel([PERMISSION.ROLE.READ, PERMISSION.ROLE.LIST]);

		expect(screen.queryByRole("button", { name: "Assign role" })).toBeNull();
		expect(screen.getByText("Assigning or removing roles requires the role update permission.")).toBeDefined();
	});

	it("renders roles read-only with a notice and hides the checker without the permissions", () => {
		renderPanel([]);

		expect(screen.queryByRole("button", { name: "Assign role" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
		expect(screen.getByText("Assigning or removing roles requires the role update permission.")).toBeDefined();
		expect(screen.getByText("Editor")).toBeDefined();
		expect(screen.queryByText("Permission checker")).toBeNull();
	});
});

describe("UserAccessPanel catalog reads", () => {
	it("searches active roles and pages the permission catalog only with the list permissions", () => {
		renderPanel([PERMISSION.ROLE.UPDATE, PERMISSION.ROLE.LIST, PERMISSION.PERMISSION.UPDATE, PERMISSION.PERMISSION.LIST]);

		expect(listCalls.find((call) => call.resource === "roles")).toMatchObject({ input: { page: 1, limit: 20, filter: { isActive: { eq: true } } }, enabled: true });
		expect(listCalls.find((call) => call.resource === "permissions")).toMatchObject({ input: { page: 1, limit: 100 }, enabled: true });
	});

	it("skips both catalog reads without LIST ROLE / LIST PERMISSION, and still shows the direct grants", () => {
		renderPanel([PERMISSION.ROLE.UPDATE]);

		expect(listCalls.every((call) => !call.enabled)).toBe(true);
		expect(screen.getByRole("tab", { name: "Direct Permission Grants (1)" })).toBeDefined();
	});
});

describe("UserAccessPanel mutation failures", () => {
	it("surfaces every failed role, grant and check mutation as an error toast with the API reason", () => {
		const errorToast = vi.spyOn(toastMessage, "error").mockImplementation(() => "toast-id");
		renderPanel([PERMISSION.ROLE.UPDATE, PERMISSION.PERMISSION.UPDATE, PERMISSION.PERMISSION.READ]);
		const failure = new ApiError({ error: "CONFLICT", message: "A user can have at most 5 roles.", statusCode: 409 });

		// The panel registers five mutations: assign, remove, grant, revoke, check.
		const firstRender = mutationOptions.slice(0, 5);
		for (const options of firstRender) {
			options.onError?.(failure);
		}

		expect(firstRender.every((options) => options.onError !== undefined)).toBe(true);
		expect(errorToast.mock.calls.map(([toast]) => toast.title)).toEqual([
			"Could not assign the role",
			"Could not remove the role",
			"Could not grant the permission",
			"Could not revoke the permission",
			"Could not check the permission",
		]);
		expect(errorToast.mock.calls.every(([toast]) => toast.description === "A user can have at most 5 roles.")).toBe(true);
	});
});

describe("UserAccessPanel controls", () => {
	installJsdomUiShims();

	it("removes a role, assigns a picked one, revokes a direct grant and runs a check", async () => {
		renderPanel([PERMISSION.ROLE.UPDATE, PERMISSION.ROLE.LIST, PERMISSION.PERMISSION.UPDATE, PERMISSION.PERMISSION.LIST, PERMISSION.PERMISSION.READ]);

		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		expect(mutateMock).toHaveBeenLastCalledWith({ userId: USER.id, roleId: "role-editor" });

		// Nothing picked yet: Assign does nothing.
		fireEvent.click(screen.getByRole("button", { name: "Assign role" }));
		fireEvent.click(screen.getByRole("button", { name: "Pick Viewer" }));
		fireEvent.click(screen.getByRole("button", { name: "Assign role" }));
		expect(mutateMock).toHaveBeenLastCalledWith({ userId: USER.id, roleId: "role-viewer" });

		fireEvent.click(screen.getByRole("tab", { name: /^Direct Permission Grants/u }));
		const tree = await screen.findByRole("tabpanel");
		fireEvent.click(within(tree).getByRole("button", { name: /^Uncategorized/u }));
		fireEvent.click(await within(tree).findByRole("button", { name: /^GEO/u }));
		const [granted] = await within(tree).findAllByRole("checkbox");
		fireEvent.click(granted ?? tree);
		expect(mutateMock).toHaveBeenLastCalledWith({ userId: USER.id, permissionId: "perm-geo-read" });

		// The fifth registered mutation is the check; its answer is drawn under the form.
		act((): void => {
			void mutationOptions.at(4)?.onSuccess?.({ data: { allowed: true, grants: [{ via: "role", detail: "Editor" }] } });
		});
		expect(await screen.findByText("Allowed")).toBeDefined();
	});
});

describe("UserAccessPanel after a role change", () => {
	const OTHER_USER_ID = "user-2";

	function isInvalidated(queryClient: QueryClient, queryKey: QueryKey): boolean | undefined {
		return queryClient.getQueryState(queryKey)?.isInvalidated;
	}

	it("refetches this user's detail, not other users'", async () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(apiRouter.auth.adminUserDetail.queryKey({ userId: USER.id }), null);
		queryClient.setQueryData(apiRouter.auth.adminUserDetail.queryKey({ userId: OTHER_USER_ID }), null);
		renderPanel([PERMISSION.ROLE.UPDATE], queryClient);

		// The first registered mutation is the role assignment.
		await mutationOptions.at(0)?.onSuccess?.();

		expect(isInvalidated(queryClient, apiRouter.auth.adminUserDetail.queryKey({ userId: USER.id }))).toBe(true);
		expect(isInvalidated(queryClient, apiRouter.auth.adminUserDetail.queryKey({ userId: OTHER_USER_ID }))).toBe(false);
	});
});
