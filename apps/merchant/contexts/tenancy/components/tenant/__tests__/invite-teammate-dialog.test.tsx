// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InviteTeammateDialog } from "@/contexts/tenancy/components/tenant/invite-teammate-dialog";
import { TENANT_ROLE_LABELS } from "@/contexts/tenancy/lib/tenant/role-labels";
import { TEST_ORG_SLUG } from "@/testing/authorization";
import { chooseOption } from "@/testing/select";
import { STORE_A_LOCATION, STORE_B_LOCATION } from "@/testing/tenant-context";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** Whether the API accepts the next invitation, and what it was sent. */
interface InviteScript {
	outcome: "ok" | Error;
	isPending: boolean;
	readonly inputs: object[];
	settled: Promise<void>;
}

const script = vi.hoisted((): InviteScript => ({ outcome: "ok", isPending: false, inputs: [], settled: Promise.resolve() }));
const toastSuccess = vi.hoisted(() => vi.fn<(message: { readonly title: string }) => void>());

vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				inviteMember: {
					useMutation: (options: MutationOptions): object => ({
						isPending: script.isPending,
						mutate: (input: object): void => {
							script.inputs.push(input);
							if (script.outcome === "ok") {
								script.settled = options.onSuccess();
								return;
							}
							options.onError(script.outcome);
						},
					}),
				},
			},
		},
	}),
}));

const REFUSED = new ApiError({ message: "Already a member", error: "CONFLICT", statusCode: 409 });

function renderDialog(locations = [STORE_A_LOCATION, STORE_B_LOCATION]): { readonly onClose: ReturnType<typeof vi.fn>; readonly onInvited: ReturnType<typeof vi.fn> } {
	const onClose = vi.fn<(open: boolean) => void>();
	const onInvited = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
	render(<InviteTeammateDialog tenantSlug={TEST_ORG_SLUG} locations={locations} onClose={onClose} onInvited={onInvited} />, { wrapper: UiKitTestProviders });
	return { onClose, onInvited };
}

function typeEmail(email: string): void {
	fireEvent.change(screen.getByLabelText("Email address"), { target: { value: email } });
}

async function send(): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Send invitation" }));
		await script.settled;
	});
}

beforeEach((): void => {
	script.outcome = "ok";
	script.isPending = false;
	script.inputs.length = 0;
	script.settled = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("InviteTeammateDialog", () => {
	it("invites a cashier to every store by default, then refreshes the team and closes", async () => {
		const { onClose, onInvited } = renderDialog();
		expect(screen.getByText("All-stores access includes stores you add later.")).toBeTruthy();

		typeEmail("new@example.com");
		await send();

		expect(script.inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, email: "new@example.com", role: "CASHIER", locationScopeType: "ALL_LOCATIONS", locationIds: [] }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Invitation sent" });
		expect(onInvited).toHaveBeenCalledTimes(1);
		expect(onClose).toHaveBeenCalledWith(false);
	});

	it("invites a manager to the stores ticked, leaving out one unticked again", async () => {
		renderDialog();

		typeEmail("lead@example.com");
		await chooseOption("Role", TENANT_ROLE_LABELS.MANAGER);
		await chooseOption("Stores", "Selected stores");
		fireEvent.click(screen.getByRole("checkbox", { name: STORE_A_LOCATION.name }));
		fireEvent.click(screen.getByRole("checkbox", { name: STORE_B_LOCATION.name }));
		fireEvent.click(screen.getByRole("checkbox", { name: STORE_A_LOCATION.name }));
		await send();

		expect(script.inputs).toEqual([
			{ tenantSlug: TEST_ORG_SLUG, email: "lead@example.com", role: "MANAGER", locationScopeType: "SELECTED", locationIds: [STORE_B_LOCATION.id] },
		]);
	});

	it("forgets the ticked stores when going back to every store", async () => {
		renderDialog();

		typeEmail("new@example.com");
		await chooseOption("Stores", "Selected stores");
		fireEvent.click(screen.getByRole("checkbox", { name: STORE_A_LOCATION.name }));
		await chooseOption("Stores", "All stores");
		await send();

		expect(script.inputs).toEqual([expect.objectContaining({ locationScopeType: "ALL_LOCATIONS", locationIds: [] })]);
	});

	it("says when there are no stores to pick yet", async () => {
		renderDialog([]);

		await chooseOption("Stores", "Selected stores");

		expect(screen.getByText("No active stores yet.")).toBeTruthy();
	});

	it("checks the email before asking the API", async () => {
		renderDialog();

		typeEmail("not-an-email");
		await send();

		expect(screen.getByRole("alert").textContent).not.toBe("");
		expect(script.inputs).toEqual([]);
	});

	it("shows why the API refused the invitation, and stays open", async () => {
		script.outcome = REFUSED;
		const { onClose } = renderDialog();

		typeEmail("taken@example.com");
		await send();

		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
		expect(onClose).not.toHaveBeenCalled();
	});

	it("shows its progress while sending", () => {
		script.isPending = true;
		renderDialog();

		expect(screen.getByRole("button", { name: "Sending invite…" }).hasAttribute("disabled")).toBe(true);
	});
});
