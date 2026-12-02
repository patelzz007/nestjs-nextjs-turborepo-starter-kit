// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { epochMs, type TenantGrantResponse, type TenantMemberAccessResponse, type TenantRoleResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { grantStoreLabel, TeamMemberAccessPageView } from "@/contexts/tenancy/components/access/team-member-access-page-view";
import { tenantRoutes } from "@/lib/routes";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { chooseOption } from "@/testing/select";
import { contextQueryState, STORE_A_LOCATION, STORE_B_LOCATION, TWO_STORE_CONTEXT } from "@/testing/tenant-context";

/** How one mutation behaves when the page calls it: its own callbacks run, and its hook reports the result. */
interface ScriptedMutation {
	outcome: "ok" | Error;
	readonly inputs: object[];
	/** Still on its way: the call is held, never answered. */
	isPending?: boolean;
}

/** Whether the store's roles have loaded. */
const rolesState = vi.hoisted((): { isLoaded: boolean } => ({ isLoaded: true }));

interface MutationOptions {
	readonly onSuccess?: () => Promise<void>;
	readonly onError?: (error: Error) => void;
}

interface AccessState {
	member: object;
	grants: object;
	context: object;
	readonly mutations: Map<string, ScriptedMutation>;
}

const state = vi.hoisted((): AccessState => ({ member: {}, grants: {}, context: {}, mutations: new Map() }));
const { push, toastSuccess, settled } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	settled: { current: Promise.resolve() },
}));

function scripted(name: string): ScriptedMutation {
	const existing = state.mutations.get(name);
	if (existing !== undefined) {
		return existing;
	}
	const created: ScriptedMutation = { outcome: "ok", inputs: [] };
	state.mutations.set(name, created);
	return created;
}

/** A mutation hook whose `error` follows the last call, like TanStack's. */
function useScriptedMutation(name: string, options: MutationOptions): object {
	const script = scripted(name);
	const [error, setError] = React.useState<Error | null>(null);
	return {
		isPending: script.isPending === true,
		error,
		reset: (): void => {
			setError(null);
		},
		// Like TanStack Query: the hook's callbacks run first, then the ones given to this call.
		mutate: (input: object, callOptions?: { readonly onSuccess?: () => void }): void => {
			script.inputs.push(input);
			if (script.outcome === "ok") {
				settled.current = options.onSuccess?.() ?? Promise.resolve();
				callOptions?.onSuccess?.();
				return;
			}
			setError(script.outcome);
			options.onError?.(script.outcome);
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
				member: { useQuery: (): object => state.member },
				roles: { useQuery: (): object => (rolesState.isLoaded ? { data: { data: [OWNER_ROLE, CASHIER_ROLE] } } : { data: undefined }) },
				memberGrants: { useQuery: (): object => state.grants },
				changeMemberRole: { useMutation: (options: MutationOptions): object => useScriptedMutation("changeRole", options) },
				revokeGrant: { useMutation: (options: MutationOptions): object => useScriptedMutation("revoke", options) },
				grant: { useMutation: (options: MutationOptions): object => useScriptedMutation("grant", options) },
				removeMember: { useMutation: (options: MutationOptions): object => useScriptedMutation("remove", options) },
			},
			tenants: { context: { useQuery: (): object => state.context } },
		},
	}),
}));

const OWNER_ROLE: TenantRoleResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000a1",
	name: "Owner",
	templateKey: "OWNER",
	permissions: [{ action: "READ", resource: "REWARD" }],
	holderCount: 1,
};
const CASHIER_ROLE: TenantRoleResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000a3",
	name: "Cashier",
	templateKey: "CASHIER",
	permissions: [{ action: "READ", resource: "REWARD" }],
	holderCount: 2,
};
const MEMBER: TenantMemberAccessResponse = {
	membershipId: "0199a1b2-0000-7000-8000-0000000000b1",
	userId: "0199a1b2-0000-7000-8000-0000000000c1",
	fullName: "Siti Cashier",
	email: "siti@example.com",
	roleId: CASHIER_ROLE.id,
	roleName: "Cashier",
	templateKey: "CASHIER",
	locationScopeType: "ALL_LOCATIONS",
	locationIds: [],
};
const GRANT: TenantGrantResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000d1",
	membershipId: MEMBER.membershipId,
	permission: { action: "READ", resource: "ANALYTICS" },
	locationId: STORE_A_LOCATION.id,
	expiresAt: null,
	grantedBy: "owner",
	grantedVia: null,
	grantedAt: epochMs(1),
};

const REFUSED = new ApiError({ message: "Not allowed", error: "FORBIDDEN", statusCode: 403 });

let queryClient: QueryClient;

function loaded(data: object): object {
	return { data: { data }, isLoading: false };
}

function renderPage(): void {
	queryClient = new QueryClient();
	renderWithAuthorization(
		<QueryClientProvider client={queryClient}>
			<TeamMemberAccessPageView tenantSlug={TEST_ORG_SLUG} membershipId={MEMBER.membershipId} />
		</QueryClientProvider>,
		{ role: "OWNER" },
	);
}

/** Presses the dialog's confirm button and lets the page's success handler finish. */
async function confirmDialog(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));
		await settled.current;
	});
}

beforeEach((): void => {
	state.member = loaded(MEMBER);
	state.grants = loaded([GRANT]);
	state.context = contextQueryState(TWO_STORE_CONTEXT);
	state.mutations.clear();
	settled.current = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("grantStoreLabel", () => {
	it("names the store a grant is limited to, every store for none, and a closed one it no longer lists", () => {
		expect(grantStoreLabel(null, [STORE_A_LOCATION])).toBe("Every store");
		expect(grantStoreLabel(STORE_A_LOCATION.id, [STORE_A_LOCATION])).toBe(STORE_A_LOCATION.name);
		expect(grantStoreLabel(STORE_B_LOCATION.id, [STORE_A_LOCATION])).toBe("A closed store");
	});
});

describe("TeamMemberAccessPageView: loading and missing", () => {
	it("shows a busy placeholder while the member loads", () => {
		state.member = { data: undefined, isLoading: true };
		renderPage();

		expect(screen.getByLabelText("Loading member").getAttribute("aria-busy")).toBe("true");
	});

	it("still shows the member before the store's context arrives, naming no stores", () => {
		state.context = { data: undefined, isLoading: true };
		state.member = loaded({ ...MEMBER, locationScopeType: "SELECTED", locationIds: [STORE_A_LOCATION.id] });
		renderPage();

		expect(screen.getByText("Stores: A closed store")).toBeTruthy();
	});
});

describe("TeamMemberAccessPageView: role", () => {
	it("offers no role change while the store's roles load", () => {
		rolesState.isLoaded = false;
		renderPage();

		expect(screen.getByRole("button", { name: "Change role" }).hasAttribute("disabled")).toBe(true);
		rolesState.isLoaded = true;
	});

	it("names the stores a member is limited to", () => {
		state.member = loaded({ ...MEMBER, locationScopeType: "SELECTED", locationIds: [STORE_A_LOCATION.id, STORE_B_LOCATION.id] });
		renderPage();

		expect(screen.getByText(`Stores: ${STORE_A_LOCATION.name}, ${STORE_B_LOCATION.name}`)).toBeTruthy();
	});

	it("changes the role after confirming, then refreshes the roles and the team list", async () => {
		renderPage();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");
		expect(screen.getByRole("button", { name: "Change role" }).hasAttribute("disabled")).toBe(true);

		await chooseOption("Change role to", "Owner");
		fireEvent.click(screen.getByRole("button", { name: "Change role" }));
		expect(screen.getByRole("alertdialog").textContent).toContain("Make Siti Cashier a Owner?");
		await confirmDialog("Change role");

		expect(scripted("changeRole").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, membershipId: MEMBER.membershipId, roleId: OWNER_ROLE.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Role changed to Owner" });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenantAccess.roles.scopeKey({ tenantSlug: TEST_ORG_SLUG }) });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenants.listMembers.scopeKey({ tenantSlug: TEST_ORG_SLUG }) });
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});

	it("keeps the dialog open with the API's reason when the change is refused", async () => {
		scripted("changeRole").outcome = REFUSED;
		renderPage();

		await chooseOption("Change role to", "Owner");
		fireEvent.click(screen.getByRole("button", { name: "Change role" }));
		await confirmDialog("Change role");

		expect(within(screen.getByRole("alertdialog")).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));

		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
		expect(scripted("changeRole").inputs).toHaveLength(1);
	});
});

describe("TeamMemberAccessPageView: extra permissions", () => {
	it("lists each grant with its store and who gave it", () => {
		state.grants = loaded([GRANT, { ...GRANT, id: "0199a1b2-0000-7000-8000-0000000000d2", locationId: null, grantedVia: "Manager" }]);
		renderPage();

		expect(screen.getByText(STORE_A_LOCATION.name)).toBeTruthy();
		expect(screen.getByText(/Every store/u, { selector: "li p" }).textContent).toBe("Every store · given by a Manager");
	});

	it("says so when there are none, and shows a placeholder while they load", () => {
		state.grants = loaded([]);
		renderPage();
		expect(screen.getByText("No extra permissions. Their role decides everything they can do.")).toBeTruthy();
		cleanup();

		state.grants = { data: undefined, isLoading: true };
		renderPage();
		expect(screen.getByLabelText("Loading extra permissions")).toBeTruthy();
	});

	it("takes a permission back after confirming, and refreshes the list", async () => {
		renderPage();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		fireEvent.click(screen.getByRole("button", { name: "Take back" }));
		await confirmDialog("Take it back");

		expect(scripted("revoke").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, grantId: GRANT.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Permission taken back" });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenantAccess.memberGrants.scopeKey({ tenantSlug: TEST_ORG_SLUG, membershipId: MEMBER.membershipId }) });
	});

	it("shows why a permission could not be taken back, and closes on cancel", async () => {
		scripted("revoke").outcome = REFUSED;
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Take back" }));
		await confirmDialog("Take it back");
		expect(within(screen.getByRole("alertdialog")).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));

		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});
});

describe("TeamMemberAccessPageView: giving a permission", () => {
	function submitGrant(): void {
		fireEvent.click(screen.getByRole("button", { name: "Give permission" }));
	}

	it("asks which permission first", () => {
		renderPage();

		submitGrant();

		expect(screen.getByText("Choose a permission to give.")).toBeTruthy();
		expect(scripted("grant").inputs).toEqual([]);
	});

	it("says it is giving, and takes no second grant, while one is on its way", () => {
		scripted("grant").isPending = true;
		renderPage();

		expect(screen.getByRole("button", { name: "Giving…" }).hasAttribute("disabled")).toBe(true);
	});

	it("gives a permission at one store for good, then clears the choice", async () => {
		renderPage();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		await chooseOption("Permission", "Analytics · View");
		await chooseOption("Where", STORE_B_LOCATION.name);
		await chooseOption("For how long", "Permanent");
		await act(async (): Promise<void> => {
			submitGrant();
			await settled.current;
		});

		expect(scripted("grant").inputs).toEqual([
			{ tenantSlug: TEST_ORG_SLUG, membershipId: MEMBER.membershipId, permission: { action: "READ", resource: "ANALYTICS" }, locationId: STORE_B_LOCATION.id },
		]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Permission given" });
		expect(invalidate).toHaveBeenCalled();
	});

	it("gives a permission at every store for 48 hours by default", async () => {
		renderPage();

		await chooseOption("Permission", "Analytics · View");
		submitGrant();

		const [input] = scripted("grant").inputs;
		expect(input).toMatchObject({ permission: { action: "READ", resource: "ANALYTICS" } });
		expect(input).not.toHaveProperty("locationId");
		expect(input).toHaveProperty("expiresAt");
	});

	it("asks for the last day when it lasts until a date", async () => {
		renderPage();

		await chooseOption("Permission", "Analytics · View");
		await chooseOption("For how long", "Until a date");
		expect(screen.getByRole("button", { name: "Last day" })).toBeTruthy();
		submitGrant();

		expect(screen.getByText("Choose the last day it should last.")).toBeTruthy();
		expect(scripted("grant").inputs).toEqual([]);
	});

	it("shows why the API refused to give it", async () => {
		scripted("grant").outcome = REFUSED;
		renderPage();

		await chooseOption("Permission", "Analytics · View");
		submitGrant();

		expect(screen.getByText(resolveAuthErrorMessage(REFUSED))).toBeTruthy();
	});
});

describe("TeamMemberAccessPageView: removal", () => {
	it("removes the member after confirming, then returns to the team", async () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Remove Siti Cashier" }));
		await confirmDialog("Remove from team");

		expect(scripted("remove").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, membershipId: MEMBER.membershipId }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Siti Cashier removed from the team" });
		expect(push).toHaveBeenCalledWith(tenantRoutes(TEST_ORG_SLUG).settings.team);
	});

	it("keeps the dialog open with the reason when removal is refused", async () => {
		scripted("remove").outcome = REFUSED;
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Remove Siti Cashier" }));
		await confirmDialog("Remove from team");

		expect(within(screen.getByRole("alertdialog")).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
		expect(push).not.toHaveBeenCalled();
	});
});
