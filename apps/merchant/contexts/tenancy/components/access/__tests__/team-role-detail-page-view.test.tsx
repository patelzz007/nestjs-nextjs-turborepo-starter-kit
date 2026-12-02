// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { ApiErrorCodes, type TenantRoleHolders, type TenantRoleResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isRoleInUseError, TeamRoleDetailPageView } from "@/contexts/tenancy/components/access/team-role-detail-page-view";
import { tenantRoutes } from "@/lib/routes";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { chooseOption } from "@/testing/select";

interface ScriptedMutation {
	readonly outcomes: ("ok" | Error)[];
	readonly inputs: object[];
}

interface MutationOptions {
	readonly onSuccess?: () => Promise<void> | void;
	readonly onError?: (error: Error) => void;
}

interface RoleState {
	roles: object;
	holders: { readonly data: { readonly data: TenantRoleHolders } | undefined; readonly isLoading: boolean };
	readonly mutations: Map<string, ScriptedMutation>;
}

const state = vi.hoisted((): RoleState => ({ roles: {}, holders: { data: undefined, isLoading: true }, mutations: new Map() }));
const { push, toastSuccess, refetchHolders, settled } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	refetchHolders: vi.fn<() => Promise<void>>(),
	settled: { current: Promise.resolve() },
}));

function scripted(name: string): ScriptedMutation {
	const existing = state.mutations.get(name);
	if (existing !== undefined) {
		return existing;
	}
	const created: ScriptedMutation = { outcomes: [], inputs: [] };
	state.mutations.set(name, created);
	return created;
}

/** A mutation hook: each call takes the next scripted outcome ("ok" once they run out), and `error` follows the last call. */
function useScriptedMutation(name: string, options: MutationOptions): object {
	const script = scripted(name);
	const [error, setError] = React.useState<Error | null>(null);
	return {
		isPending: false,
		error,
		reset: (): void => {
			setError(null);
		},
		mutate: (input: object): void => {
			script.inputs.push(input);
			const outcome = script.outcomes.shift() ?? "ok";
			if (outcome === "ok") {
				setError(null);
				settled.current = Promise.resolve(options.onSuccess?.());
				return;
			}
			setError(outcome);
			options.onError?.(outcome);
		},
	};
}

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenantAccess: {
				roles: { useQuery: (): object => state.roles },
				roleHolders: { useQuery: (): object => ({ ...state.holders, refetch: refetchHolders }) },
				resetRole: { useMutation: (options: MutationOptions): object => useScriptedMutation("reset", options) },
				deleteRole: { useMutation: (options: MutationOptions): object => useScriptedMutation("delete", options) },
				reassignHolders: { useMutation: (options: MutationOptions): object => useScriptedMutation("reassign", options) },
			},
		},
	}),
}));

const OWNER: TenantRoleResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000a1",
	name: "Owner",
	templateKey: "OWNER",
	permissions: [{ action: "READ", resource: "REWARD" }],
	holderCount: 1,
};
const MANAGER: TenantRoleResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000a2",
	name: "Manager",
	templateKey: "MANAGER",
	permissions: [{ action: "READ", resource: "REWARD" }],
	holderCount: 0,
};
const CASHIER: TenantRoleResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000a3",
	name: "Cashier",
	templateKey: "CASHIER",
	permissions: [{ action: "READ", resource: "REWARD" }],
	holderCount: 2,
};
const FLOOR_LEAD: TenantRoleResponse = { id: "0199a1b2-0000-7000-8000-0000000000a4", name: "Floor lead", templateKey: null, permissions: [], holderCount: 0 };

const IN_USE = new ApiError({ message: "Role in use", error: ApiErrorCodes.CONFLICT, statusCode: 409 });
const REFUSED = new ApiError({ message: "Not allowed", error: "FORBIDDEN", statusCode: 403 });
const SITI = { membershipId: "0199a1b2-0000-7000-8000-0000000000b1", userId: "0199a1b2-0000-7000-8000-0000000000e1", fullName: "Siti", email: "siti@example.com" };
const RAVI = { membershipId: "0199a1b2-0000-7000-8000-0000000000b2", userId: "0199a1b2-0000-7000-8000-0000000000e2", fullName: "Ravi", email: "ravi@example.com" };
const HOLDERS: TenantRoleHolders = { holdersVersion: "v1", holders: [SITI, RAVI] };

let queryClient: QueryClient;

function renderRole(roleId: string): void {
	queryClient = new QueryClient();
	renderWithAuthorization(
		<QueryClientProvider client={queryClient}>
			<TeamRoleDetailPageView tenantSlug={TEST_ORG_SLUG} roleId={roleId} />
		</QueryClientProvider>,
		{ role: "OWNER" },
	);
}

function dialog(): HTMLElement {
	return screen.getByRole("alertdialog");
}

async function confirmDialog(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(within(dialog()).getByRole("button", { name }));
		await settled.current;
	});
}

beforeEach((): void => {
	state.roles = { data: { data: [OWNER, MANAGER, CASHIER, FLOOR_LEAD] }, isLoading: false };
	state.holders = { data: { data: HOLDERS }, isLoading: false };
	state.mutations.clear();
	settled.current = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("isRoleInUseError", () => {
	it("is a conflict from the API, and nothing else", () => {
		expect(isRoleInUseError(IN_USE)).toBe(true);
		expect(isRoleInUseError(REFUSED)).toBe(false);
		expect(isRoleInUseError(new Error("conflict"))).toBe(false);
		expect(isRoleInUseError(null)).toBe(false);
	});
});

describe("TeamRoleDetailPageView", () => {
	it("shows a busy placeholder while the roles load", () => {
		state.roles = { data: undefined, isLoading: true };
		renderRole(CASHIER.id);

		expect(screen.getByLabelText("Loading role").getAttribute("aria-busy")).toBe("true");
	});

	it("offers no reset for a role the store made itself", () => {
		renderRole(FLOOR_LEAD.id);

		expect(screen.getByRole("link", { name: "Edit role" }).getAttribute("href")).toBe(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.edit(FLOOR_LEAD.id));
		expect(screen.queryByRole("button", { name: "Reset to standard" })).toBeNull();
	});

	it("resets a standard role after confirming, and refreshes the roles", async () => {
		renderRole(CASHIER.id);
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		fireEvent.click(screen.getByRole("button", { name: "Reset to standard" }));
		await confirmDialog("Reset role");

		expect(scripted("reset").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, roleId: CASHIER.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Role reset to its standard permissions" });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenantAccess.roles.scopeKey({ tenantSlug: TEST_ORG_SLUG }) });
	});

	it("shows why a reset was refused, and closes on cancel", async () => {
		scripted("reset").outcomes.push(REFUSED);
		renderRole(CASHIER.id);

		fireEvent.click(screen.getByRole("button", { name: "Reset to standard" }));
		await confirmDialog("Reset role");
		expect(within(dialog()).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));

		fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});

	it("deletes a role no one holds, then returns to the roles", async () => {
		renderRole(MANAGER.id);

		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(dialog().textContent).toContain("No one holds this role.");
		await confirmDialog("Delete role");

		expect(scripted("delete").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, roleId: MANAGER.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Role deleted" });
		expect(push).toHaveBeenCalledWith(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.list);
	});

	it("shows why a delete was refused for another reason, staying in the delete dialog", async () => {
		scripted("delete").outcomes.push(REFUSED);
		renderRole(MANAGER.id);

		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		await confirmDialog("Delete role");

		expect(within(dialog()).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
		expect(dialog().textContent).toContain("Delete “Manager”?");
	});
});

describe("TeamRoleDetailPageView: moving a role's members before deleting it", () => {
	async function reachReassign(): Promise<void> {
		scripted("delete").outcomes.push(IN_USE);
		renderRole(CASHIER.id);
		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		expect(dialog().textContent).toContain("you'll choose it next");
		await confirmDialog("Delete role");
	}

	it("asks for each member's new role — never Owner — and deletes once they moved", async () => {
		await reachReassign();

		expect(dialog().textContent).toContain("Choose a new role for these members");
		await chooseOption(/^Siti/u, "Manager");
		expect(screen.queryByRole("option", { name: "Owner" })).toBeNull();
		await confirmDialog("Move members and delete");

		expect(scripted("reassign").inputs).toEqual([
			{
				tenantSlug: TEST_ORG_SLUG,
				roleId: CASHIER.id,
				holdersVersion: "v1",
				assignments: [
					{ membershipId: SITI.membershipId, roleId: MANAGER.id },
					// Untouched rows take the last role offered.
					{ membershipId: RAVI.membershipId, roleId: FLOOR_LEAD.id },
				],
			},
		]);
		expect(scripted("delete").inputs).toHaveLength(2);
		expect(push).toHaveBeenCalledWith(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.list);
	});

	it("reloads the members and says so when they changed meanwhile", async () => {
		scripted("reassign").outcomes.push(IN_USE);
		await reachReassign();

		await confirmDialog("Move members and delete");

		expect(refetchHolders).toHaveBeenCalledTimes(1);
		expect(within(dialog()).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(new Error("The members holding this role changed — check the list and try again.")));
	});

	it("shows any other refusal as it is, without reloading", async () => {
		scripted("reassign").outcomes.push(REFUSED);
		await reachReassign();

		await confirmDialog("Move members and delete");

		expect(refetchHolders).not.toHaveBeenCalled();
		expect(within(dialog()).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
	});

	it("speaks of one member in the singular, and moves nothing before the list arrives", async () => {
		state.holders = { data: { data: { holdersVersion: "v2", holders: [SITI] } }, isLoading: false };
		await reachReassign();
		expect(dialog().textContent).toContain("Choose a new role for this member");
		cleanup();

		state.holders = { data: undefined, isLoading: true };
		await reachReassign();
		fireEvent.click(within(dialog()).getByRole("button", { name: /Move members and delete|Moving/u }));
		expect(scripted("reassign").inputs).toEqual([]);
	});

	it("offers no role to move to when the Owner is the only other role, leaving the choice to the API's refusal", async () => {
		state.roles = { data: { data: [OWNER, CASHIER] }, isLoading: false };
		state.holders = { data: { data: { holdersVersion: "v3", holders: [SITI] } }, isLoading: false };
		await reachReassign();

		await confirmDialog("Move members and delete");

		expect(scripted("reassign").inputs).toEqual([
			{ tenantSlug: TEST_ORG_SLUG, roleId: CASHIER.id, holdersVersion: "v3", assignments: [{ membershipId: SITI.membershipId, roleId: "" }] },
		]);
	});

	it("closes the member dialog on cancel", async () => {
		await reachReassign();

		fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));

		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});
});
