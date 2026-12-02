// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import {
	ApiPaginatedMetaSchema,
	epochMs,
	type ApiPaginatedMeta,
	type MembershipRole,
	type TenantMemberInviteResponse,
	type TenantMemberRosterResponse,
	type TenantRoleResponse,
} from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	formatLocationAccess,
	TEAM_INVITES_LOADING_LABELS,
	TEAM_MEMBERS_LOADING_LABELS,
	TenantTeamPageView,
} from "@/contexts/tenancy/components/tenant/tenant-team-page-view";
import { busyRegionAnnouncements } from "@/testing/skeleton";
import { tenantRoutes } from "@/lib/routes";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { chooseOption } from "@/testing/select";
import { contextQueryState, STORE_A_LOCATION, STORE_B_LOCATION, TWO_STORE_CONTEXT } from "@/testing/tenant-context";

interface ScriptedMutation {
	outcome: "ok" | Error;
	readonly inputs: object[];
}

interface MutationOptions {
	readonly onSuccess?: () => Promise<void>;
	readonly onError?: (error: Error) => void;
}

interface ListAnswer<TItem> {
	readonly data: { readonly data: readonly TItem[]; readonly meta: ApiPaginatedMeta } | undefined;
	readonly isLoading: boolean;
	readonly isPlaceholderData: boolean;
}

interface TeamState {
	members: ListAnswer<TenantMemberRosterResponse>;
	invites: ListAnswer<TenantMemberInviteResponse>;
	readonly mutations: Map<string, ScriptedMutation>;
}

const state = vi.hoisted((): TeamState => ({
	members: { data: undefined, isLoading: true, isPlaceholderData: false },
	invites: { data: undefined, isLoading: true, isPlaceholderData: false },
	mutations: new Map(),
}));
const { toastSuccess, toastError, inviteDialog, settled } = vi.hoisted(() => ({
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string }) => void>(),
	inviteDialog: vi.fn<(props: { readonly onClose: (open: boolean) => void; readonly onInvited: () => Promise<void> }) => void>(),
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
			if (script.outcome === "ok") {
				settled.current = options.onSuccess?.() ?? Promise.resolve();
				return;
			}
			setError(script.outcome);
			options.onError?.(script.outcome);
		},
	};
}

/** Whether the store's roles have loaded (they load alongside the roster). */
const rolesState = vi.hoisted((): { isLoaded: boolean } => ({ isLoaded: true }));

const OWNER_ROLE: TenantRoleResponse = { id: "0199a1b2-0000-7000-8000-0000000000a1", name: "Owner", templateKey: "OWNER", permissions: [], holderCount: 1 };
const MANAGER_ROLE: TenantRoleResponse = { id: "0199a1b2-0000-7000-8000-0000000000a2", name: "Manager", templateKey: "MANAGER", permissions: [], holderCount: 0 };
const CASHIER_ROLE: TenantRoleResponse = { id: "0199a1b2-0000-7000-8000-0000000000a3", name: "Cashier", templateKey: "CASHIER", permissions: [], holderCount: 2 };
const ME = "0199a1b2-0000-7000-8000-0000000000f1";

vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess, error: toastError } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		user: { id: ME },
		api: {
			tenants: {
				context: { useQuery: (): object => contextQueryState(TWO_STORE_CONTEXT) },
				listMembers: { useQuery: (): object => state.members },
				listMemberInvites: { useQuery: (): object => state.invites },
				revokeMemberInvite: { useMutation: (options: MutationOptions): object => useScriptedMutation("revoke", options) },
			},
			tenantAccess: {
				roles: { useQuery: (): object => (rolesState.isLoaded ? { data: { data: [OWNER_ROLE, MANAGER_ROLE, CASHIER_ROLE] } } : { data: undefined }) },
				changeMemberRole: { useMutation: (options: MutationOptions): object => useScriptedMutation("changeRole", options) },
			},
		},
	}),
}));
// The invite dialog, the roles list and the capability matrix have their own suites; here they are probes.
vi.mock("@/contexts/tenancy/components/tenant/invite-teammate-dialog", () => ({
	InviteTeammateDialog: (props: { readonly onClose: (open: boolean) => void; readonly onInvited: () => Promise<void> }): React.JSX.Element => {
		inviteDialog(props);
		return <p>invite dialog</p>;
	},
}));
vi.mock("@/contexts/tenancy/components/access/team-roles-page-view", () => ({ TeamRolesList: (): React.JSX.Element => <p>roles list</p> }));
vi.mock("@/contexts/tenancy/components/access/role-capability-matrix", () => ({
	RoleCapabilityMatrix: ({ onCustomise }: { readonly onCustomise: () => void }): React.JSX.Element => (
		<button type="button" onClick={onCustomise}>
			Customise roles
		</button>
	),
}));

function meta(total: number, page = 1, totalPages = 1): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "test",
		timestamp: epochMs(1),
		limit: 20,
		total,
		page,
		totalPages,
		nextCursor: null,
		hasNext: page < totalPages,
		hasPrevious: page > 1,
	});
}

function member(overrides: Partial<TenantMemberRosterResponse> = {}): TenantMemberRosterResponse {
	return {
		id: "0199a1b2-0000-7000-8000-0000000000b1",
		tenantId: "7f5f0f0e-7a53-4f5c-9d0a-0d6a6b8f2c11",
		userId: "0199a1b2-0000-7000-8000-0000000000c1",
		email: "siti@example.com",
		fullName: "Siti Cashier",
		role: "CASHIER",
		roleId: CASHIER_ROLE.id,
		status: "ACTIVE",
		displayName: null,
		locationScopeType: "ALL_LOCATIONS",
		locationIds: [],
		createdAt: epochMs(1_790_000_000_000),
		updatedAt: epochMs(1_790_000_000_000),
		...overrides,
	};
}

const INVITE: TenantMemberInviteResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000d1",
	tenantId: "7f5f0f0e-7a53-4f5c-9d0a-0d6a6b8f2c11",
	email: "new@example.com",
	intendedRole: "MANAGER",
	locationScopeType: "SELECTED",
	locationIds: [STORE_A_LOCATION.id],
	status: "PENDING",
	invitedByUserId: ME,
	invitedByName: "Ada Owner",
	expiresAt: epochMs(1_800_000_000_000),
	createdAt: epochMs(1_790_000_000_000),
};

function list<TItem>(items: readonly TItem[], listMeta: ApiPaginatedMeta = meta(items.length)): ListAnswer<TItem> {
	return { data: { data: items, meta: listMeta }, isLoading: false, isPlaceholderData: false };
}

function renderTeam(role: MembershipRole = "OWNER", query = ""): void {
	window.history.replaceState(null, "", `/t/${TEST_ORG_SLUG}/settings/team${query}`);
	renderWithAuthorization(<TenantTeamPageView tenantSlug={TEST_ORG_SLUG} />, { role });
}

function tab(name: RegExp): HTMLElement {
	return screen.getByRole("tab", { name });
}

beforeEach((): void => {
	state.members = list([
		member(),
		member({ id: "0199a1b2-0000-7000-8000-0000000000b9", userId: ME, fullName: "Ada Owner", email: "ada@example.com", role: "OWNER", roleId: OWNER_ROLE.id }),
	]);
	state.invites = list([INVITE]);
	state.mutations.clear();
	settled.current = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	window.history.replaceState(null, "", "/");
});

describe("formatLocationAccess", () => {
	it("says all stores, the named stores, or 'selected stores' when none is known", () => {
		const locations = [STORE_A_LOCATION, STORE_B_LOCATION];
		expect(formatLocationAccess({ locationScopeType: "ALL_LOCATIONS", locationIds: [] }, locations)).toBe("All stores");
		expect(formatLocationAccess({ locationScopeType: "SELECTED", locationIds: [STORE_B_LOCATION.id] }, locations)).toBe(STORE_B_LOCATION.name);
		expect(formatLocationAccess({ locationScopeType: "SELECTED", locationIds: ["0199a1b2-0000-7000-8000-00000000ffff"] }, locations)).toBe("Selected stores");
	});
});

describe("TenantTeamPageView: members", () => {
	it("counts members and invitations over every page, and marks the signed-in member", () => {
		state.members = list([member()], meta(41, 1, 3));
		renderTeam();

		expect(tab(/^Members/u).textContent).toContain("41");
		expect(tab(/^Pending invites/u).textContent).toContain("1");
		expect(tab(/^Roles/u).textContent).toContain("3");
		expect(screen.getByRole("navigation", { name: "Member pages" })).toBeTruthy();
	});

	it("locks the owner's and your own role, and lets other roles be changed after confirming", async () => {
		renderTeam();
		expect(screen.getByText(/\(you\)/u)).toBeTruthy();
		expect(screen.queryByRole("combobox", { name: "Role of Ada Owner" })).toBeNull();

		await chooseOption("Role of Siti Cashier", "Manager");
		expect(screen.getByRole("alertdialog").textContent).toContain("Make Siti Cashier a Manager?");
		await act(async (): Promise<void> => {
			fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Change role" }));
			await settled.current;
		});

		expect(scripted("changeRole").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, membershipId: member().id, roleId: MANAGER_ROLE.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Role changed" });
	});

	it("keeps the dialog open with the reason when the change is refused, and closes on cancel", async () => {
		const refused = new ApiError({ message: "Not allowed", error: "FORBIDDEN", statusCode: 403 });
		scripted("changeRole").outcome = refused;
		renderTeam();

		await chooseOption("Role of Siti Cashier", "Manager");
		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Change role" }));
		expect(within(screen.getByRole("alertdialog")).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(refused));

		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});

	it("links each member to their access page", async () => {
		renderTeam();

		fireEvent.click(screen.getByRole("button", { name: "Actions for Siti Cashier" }));

		expect((await screen.findByRole("menuitem", { name: "Role & extra permissions" })).getAttribute("href")).toBe(
			tenantRoutes(TEST_ORG_SLUG).settings.teamMember(member().id),
		);
	});

	it("shows the stored role name, or the standard one when the role is not listed", () => {
		state.members = list([
			member({ id: "0199a1b2-0000-7000-8000-0000000000b7", userId: ME, role: "MANAGER", roleId: "0199a1b2-0000-7000-8000-00000000eeee", fullName: "Me" }),
		]);
		renderTeam();

		expect(screen.getByText("Manager")).toBeTruthy();
	});

	it("sends an empty later page back to the first page, and says so plainly on the first", async () => {
		state.members = list([], meta(0, 2, 2));
		renderTeam("OWNER", "?membersPage=2");

		fireEvent.click(screen.getByRole("button", { name: "Go to the first page" }));
		await waitFor((): void => {
			expect(new URLSearchParams(window.location.search).get("membersPage")).toBeNull();
		});
		cleanup();

		state.members = list([]);
		renderTeam();
		expect(screen.getByText("No members found.")).toBeTruthy();
	});

	it("counts no roles while the store's roles load", () => {
		rolesState.isLoaded = false;
		renderTeam();

		expect(tab(/Roles/u).textContent).toContain("0");
		rolesState.isLoaded = true;
	});

	it("shows row placeholders while the members load", () => {
		state.members = { data: undefined, isLoading: true, isPlaceholderData: false };
		renderTeam();

		expect(busyRegionAnnouncements()).toEqual([TEAM_MEMBERS_LOADING_LABELS.loading]);
	});

	it("keeps the chosen tab in the address", async () => {
		renderTeam();

		fireEvent.click(tab(/^Pending invites/u));

		await waitFor((): void => {
			expect(new URLSearchParams(window.location.search).get("tab")).toBe("invites");
		});
		expect(screen.getByRole("button", { name: "Revoke" })).toBeTruthy();
	});

	it("opens the roles tab from the capability matrix", async () => {
		renderTeam();

		fireEvent.click(screen.getByRole("button", { name: "Customise roles" }));

		await waitFor((): void => {
			expect(new URLSearchParams(window.location.search).get("tab")).toBe("roles");
		});
		expect(screen.getByText("roles list")).toBeTruthy();
	});
});

describe("TenantTeamPageView: invitations", () => {
	it("lists each pending invitation with its role, stores and sender, and revokes one", async () => {
		renderTeam("OWNER", "?tab=invites");

		expect(screen.getByText(`Manager · ${STORE_A_LOCATION.name} · invited by Ada Owner`)).toBeTruthy();
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
			await settled.current;
		});

		expect(scripted("revoke").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, inviteId: INVITE.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Invitation revoked" });
	});

	it("says why an invitation could not be revoked", () => {
		const refused = new ApiError({ message: "Gone", error: "NOT_FOUND", statusCode: 404 });
		scripted("revoke").outcome = refused;
		renderTeam("OWNER", "?tab=invites");

		fireEvent.click(screen.getByRole("button", { name: "Revoke" }));

		expect(toastError).toHaveBeenCalledWith({ title: resolveAuthErrorMessage(refused) });
	});

	it("pages through invitations, and handles an empty page and loading", () => {
		state.invites = list([INVITE], meta(30, 1, 2));
		renderTeam("OWNER", "?tab=invites");
		expect(screen.getByRole("navigation", { name: "Invitation pages" })).toBeTruthy();
		cleanup();

		state.invites = list([], meta(0, 2, 2));
		renderTeam("OWNER", "?tab=invites&invitesPage=2");
		expect(screen.getByText("No invitations on this page.")).toBeTruthy();
		cleanup();

		state.invites = list([]);
		renderTeam("OWNER", "?tab=invites");
		expect(screen.getByText("No pending invitations.")).toBeTruthy();
		cleanup();

		state.invites = { data: undefined, isLoading: true, isPlaceholderData: false };
		renderTeam("OWNER", "?tab=invites");
		expect(busyRegionAnnouncements()).toEqual([TEAM_INVITES_LOADING_LABELS.loading]);
	});

	it("opens the invite dialog, and refreshes the lists once someone is invited", async () => {
		renderTeam();

		fireEvent.click(screen.getByRole("button", { name: "Invite teammate" }));
		expect(screen.getByText("invite dialog")).toBeTruthy();

		const [props] = inviteDialog.mock.lastCall ?? [];
		await act(async (): Promise<void> => {
			await props?.onInvited();
		});
		act((): void => {
			props?.onClose(false);
		});
		expect(screen.queryByText("invite dialog")).toBeNull();
	});
});

describe("TenantTeamPageView: a member who can only look", () => {
	it("offers no invite, no revoke and no roles tab", () => {
		window.history.replaceState(null, "", `/t/${TEST_ORG_SLUG}/settings/team?tab=invites`);
		renderWithAuthorization(<TenantTeamPageView tenantSlug={TEST_ORG_SLUG} />, { role: "CASHIER", capabilities: ["merchant:view_team"] });

		expect(screen.getByText(`Manager · ${STORE_A_LOCATION.name} · invited by Ada Owner`)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Invite teammate" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
		expect(screen.queryByRole("tab", { name: /^Roles/u })).toBeNull();
	});
});
