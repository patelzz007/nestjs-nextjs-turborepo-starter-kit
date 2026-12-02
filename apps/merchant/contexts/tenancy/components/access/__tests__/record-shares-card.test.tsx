// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { ApiPaginatedMetaSchema, epochMs, LIST_MAX_LIMIT, type TenantShareResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordSharesCard, shareLevelLabel } from "@/contexts/tenancy/components/access/record-shares-card";
import { TEST_ORG_SLUG } from "@/testing/authorization";
import { chooseOption } from "@/testing/select";

interface ScriptedMutation {
	outcome: "ok" | Error;
	/** Still on its way: the call is held, never answered. */
	isPending?: boolean;
	readonly inputs: object[];
}

interface MutationOptions {
	readonly onSuccess?: () => Promise<void>;
	readonly onError?: (error: Error) => void;
}

interface SharesState {
	shares: object;
	members: object;
	readonly mutations: Map<string, ScriptedMutation>;
}

const state = vi.hoisted((): SharesState => ({ shares: {}, members: {}, mutations: new Map() }));
const { toastSuccess, settled } = vi.hoisted(() => ({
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

function useScriptedMutation(name: string, options: MutationOptions): object {
	const script = scripted(name);
	const [error, setError] = React.useState<Error | null>(null);
	return {
		isPending: script.isPending === true,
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

vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenantAccess: {
				shares: { useQuery: (): object => state.shares },
				unshare: { useMutation: (options: MutationOptions): object => useScriptedMutation("unshare", options) },
				share: { useMutation: (options: MutationOptions): object => useScriptedMutation("share", options) },
			},
			tenants: { listMembers: { useQuery: (): object => state.members } },
		},
	}),
}));

const RECORD = "0199a1b2-0000-7000-8000-00000000c0de";
const SITI = { id: "0199a1b2-0000-7000-8000-0000000000b1", fullName: "Siti Cashier" };
const SHARE: TenantShareResponse = {
	id: "0199a1b2-0000-7000-8000-0000000000e1",
	resource: "REWARD",
	resourceId: RECORD,
	membershipId: SITI.id,
	level: "VIEW",
	expiresAt: null,
	sharedBy: "owner",
	sharedAt: epochMs(1),
};
const REFUSED = new ApiError({ message: "Not allowed", error: "FORBIDDEN", statusCode: 403 });

let queryClient: QueryClient;

function membersAnswer(total: number): object {
	return {
		data: {
			data: [SITI],
			meta: ApiPaginatedMetaSchema.parse({
				correlationId: "test",
				timestamp: epochMs(1),
				limit: LIST_MAX_LIMIT,
				total,
				page: 1,
				totalPages: 1,
				nextCursor: null,
				hasNext: false,
				hasPrevious: false,
			}),
		},
	};
}

function renderCard(): void {
	queryClient = new QueryClient();
	render(
		<QueryClientProvider client={queryClient}>
			<RecordSharesCard tenantSlug={TEST_ORG_SLUG} resource="REWARD" resourceId={RECORD} timeZone="Asia/Kuala_Lumpur" />
		</QueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

async function submitShare(): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Share" }));
		await settled.current;
	});
}

beforeEach((): void => {
	state.shares = { data: { data: [SHARE] }, isLoading: false };
	state.members = membersAnswer(1);
	state.mutations.clear();
	settled.current = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("shareLevelLabel", () => {
	it("reads each access level", () => {
		expect(shareLevelLabel("VIEW")).toBe("Can view");
		expect(shareLevelLabel("EDIT")).toBe("Can edit");
	});
});

describe("RecordSharesCard: who it is shared with", () => {
	it("shows a placeholder while the shares load, and says when there are none", () => {
		state.shares = { data: undefined, isLoading: true };
		renderCard();
		expect(screen.getByLabelText("Loading shares")).toBeTruthy();
		cleanup();

		state.shares = { data: { data: [] }, isLoading: false };
		renderCard();
		expect(screen.getByText(/^Not shared with anyone\./u)).toBeTruthy();
	});

	it("names a share with a teammate who has since left as a former teammate", () => {
		state.members = { data: undefined };
		renderCard();

		expect(screen.getByText("A former teammate")).toBeTruthy();
	});

	it("stops sharing after confirming, and refreshes the shares", async () => {
		renderCard();
		const invalidate = vi.spyOn(queryClient, "invalidateQueries");

		fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
		expect(screen.getByRole("alertdialog").textContent).toContain("Stop sharing with Siti Cashier?");
		await act(async (): Promise<void> => {
			fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stop sharing" }));
			await settled.current;
		});

		expect(scripted("unshare").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, shareId: SHARE.id }]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Stopped sharing" });
		expect(invalidate).toHaveBeenCalledWith({ queryKey: apiRouter.tenantAccess.shares.scopeKey({ tenantSlug: TEST_ORG_SLUG }) });
	});

	it("keeps the dialog open with the reason when stopping is refused, and closes on cancel", async () => {
		scripted("unshare").outcome = REFUSED;
		renderCard();

		fireEvent.click(screen.getByRole("button", { name: "Stop sharing" }));
		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Stop sharing" }));
		expect(within(screen.getByRole("alertdialog")).getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));

		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});
});

describe("RecordSharesCard: sharing with one more teammate", () => {
	it("shares for a week to view by default", async () => {
		renderCard();

		await chooseOption("Teammate", "Siti Cashier");
		await submitShare();

		const [input] = scripted("share").inputs;
		expect(input).toMatchObject({ tenantSlug: TEST_ORG_SLUG, resource: "REWARD", resourceId: RECORD, membershipId: SITI.id, level: "VIEW" });
		expect(input).toHaveProperty("expiresAt");
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Shared" });
	});

	it("says it is sharing, and takes no second share, while one is on its way", () => {
		scripted("share").isPending = true;
		renderCard();

		const button = screen.getByRole("button", { name: "Sharing…" });
		expect(button.hasAttribute("disabled")).toBe(true);
		scripted("share").isPending = false;
	});

	it("shares to edit, for good", async () => {
		renderCard();

		await chooseOption("Teammate", "Siti Cashier");
		await chooseOption("Access", "Can edit");
		await chooseOption("For how long", "Permanent");
		await submitShare();

		const [input] = scripted("share").inputs;
		expect(input).toMatchObject({ level: "EDIT" });
		expect(input).not.toHaveProperty("expiresAt");
	});

	it("asks for the last day when it lasts until a date", async () => {
		renderCard();

		await chooseOption("Teammate", "Siti Cashier");
		await chooseOption("For how long", "Until a date");
		await submitShare();

		expect(screen.getByText("Choose the last day it should last.")).toBeTruthy();
		expect(scripted("share").inputs).toEqual([]);
	});

	it("shows why sharing was refused", async () => {
		scripted("share").outcome = REFUSED;
		renderCard();

		await chooseOption("Teammate", "Siti Cashier");
		await submitShare();

		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
	});

	it("says only the first page of teammates is offered when there are more", () => {
		state.members = membersAnswer(LIST_MAX_LIMIT + 1);
		renderCard();

		expect(screen.getByText(`Showing the first ${String(LIST_MAX_LIMIT)} teammates.`)).toBeTruthy();
	});
});
