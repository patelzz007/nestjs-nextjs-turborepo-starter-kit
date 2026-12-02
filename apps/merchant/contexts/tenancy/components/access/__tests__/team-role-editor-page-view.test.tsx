// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import type { TenantRoleResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TeamRoleEditorPageView } from "@/contexts/tenancy/components/access/team-role-editor-page-view";
import { tenantRoutes } from "@/lib/routes";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";

interface MutationOptions {
	readonly onSuccess: (result: { readonly data: TenantRoleResponse }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface EditorState {
	roles: object;
	outcome: "ok" | Error;
	isPending: boolean;
	settled: Promise<void>;
}

const state = vi.hoisted((): EditorState => ({ roles: {}, outcome: "ok", isPending: false, settled: Promise.resolve() }));
const { calls, push, toastSuccess } = vi.hoisted(() => ({
	calls: vi.fn<(name: string, input: object) => void>(),
	push: vi.fn<(href: string) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
}));

const FLOOR_LEAD: TenantRoleResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000a4",
	name: "Floor lead",
	templateKey: null,
	permissions: [{ action: "READ", resource: "REWARD" }],
	holderCount: 0,
};
const OWNER: TenantRoleResponse = { id: "0199a1b2-0000-7000-8000-0000000000a1", name: "Owner", templateKey: "OWNER", permissions: [], holderCount: 1 };

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: state.isPending,
		mutate: (input: object): void => {
			calls(name, input);
			if (state.outcome === "ok") {
				state.settled = options.onSuccess({ data: { ...FLOOR_LEAD, id: "0199a1b2-0000-7000-8000-0000000000b5" } });
			} else {
				options.onError(state.outcome);
			}
		},
	});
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
				createRole: { useMutation: mutation("create") },
				updateRole: { useMutation: mutation("update") },
			},
		},
	}),
}));

function renderEditor(roleId?: string): void {
	renderWithAuthorization(<TeamRoleEditorPageView tenantSlug={TEST_ORG_SLUG} {...(roleId === undefined ? {} : { roleId })} />, { role: "OWNER" });
}

async function save(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await state.settled;
	});
}

beforeEach((): void => {
	state.roles = { data: { data: [OWNER, FLOOR_LEAD] }, isLoading: false };
	state.outcome = "ok";
	state.isPending = false;
	state.settled = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("TeamRoleEditorPageView: a new role", () => {
	it("creates the role, refreshes the roles and opens it", async () => {
		renderEditor();

		fireEvent.change(screen.getByLabelText("Role name"), { target: { value: "Floor lead" } });
		fireEvent.click(document.getElementById("role-permission-REWARD.READ") ?? document.body);
		await save("Create role");

		expect(calls).toHaveBeenCalledWith("create", { tenantSlug: TEST_ORG_SLUG, name: "Floor lead", permissions: [{ action: "READ", resource: "REWARD" }] });
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Role created" });
		expect(push).toHaveBeenCalledWith(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.detail("0199a1b2-0000-7000-8000-0000000000b5"));
		expect(screen.getByRole("link", { name: "Cancel" }).getAttribute("href")).toBe(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.list);
	});

	it("shows why the API refused the role", async () => {
		const refused = new ApiError({ message: "Name taken", error: "CONFLICT", statusCode: 409 });
		state.outcome = refused;
		renderEditor();

		fireEvent.change(screen.getByLabelText("Role name"), { target: { value: "Floor lead" } });
		await save("Create role");

		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(refused));
	});

	it("shows its progress while saving", () => {
		state.isPending = true;
		renderEditor();

		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
	});
});

describe("TeamRoleEditorPageView: an existing role", () => {
	it("starts from the role, unticks a permission and saves it", async () => {
		renderEditor(FLOOR_LEAD.id);

		expect(screen.getByLabelText("Role name")).toHaveProperty("value", "Floor lead");
		fireEvent.click(document.getElementById("role-permission-REWARD.READ") ?? document.body);
		fireEvent.change(screen.getByLabelText("Role name"), { target: { value: "Floor manager" } });
		await save("Save role");

		expect(calls).toHaveBeenCalledWith("update", { tenantSlug: TEST_ORG_SLUG, roleId: FLOOR_LEAD.id, name: "Floor manager", permissions: [] });
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Role saved" });
		expect(screen.getByRole("link", { name: "Cancel" }).getAttribute("href")).toBe(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.detail(FLOOR_LEAD.id));
	});

	it("shows a placeholder while the roles load", () => {
		state.roles = { data: undefined, isLoading: true };
		renderEditor(FLOOR_LEAD.id);

		expect(screen.getByLabelText("Loading role").getAttribute("aria-busy")).toBe("true");
	});

	it("says so when the role does not exist", () => {
		renderEditor("0199a1b2-0000-7000-8000-00000000ffff");

		expect(screen.getByText("Role not found")).toBeTruthy();
	});

	it("never offers to change the Owner role, linking back to it", () => {
		renderEditor(OWNER.id);

		expect(screen.getByText("The Owner role can't be changed")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to the role" }).getAttribute("href")).toBe(tenantRoutes(TEST_ORG_SLUG).settings.teamRoles.detail(OWNER.id));
		expect(screen.queryByLabelText("Role name")).toBeNull();
	});
});
