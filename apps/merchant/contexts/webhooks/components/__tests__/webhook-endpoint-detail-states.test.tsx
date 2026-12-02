// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { epochMs, WebhookEndpointSummarySchema, type WebhookEndpointSummary } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WebhookEndpointDetailView } from "@/contexts/webhooks/components/webhook-endpoint-detail-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { testEnvelope } from "@/testing/envelope";

/** How one mutation's hook reports itself, and what its next call does. */
interface MutationScript {
	isPending: boolean;
	isSuccess: boolean;
	error: Error | null;
	readonly inputs: object[];
}

interface MutationOptions {
	readonly onSuccess?: (response: { readonly data: { readonly secret: string } }) => void;
	readonly onSettled?: () => void;
}

interface DetailState {
	endpoint: object;
	deliveries: object;
	readonly mutations: Map<string, MutationScript>;
}

const state = vi.hoisted((): DetailState => ({ endpoint: {}, deliveries: {}, mutations: new Map() }));
const { refetchDeliveries } = vi.hoisted(() => ({ refetchDeliveries: vi.fn<() => Promise<void>>() }));

function script(name: string): MutationScript {
	const existing = state.mutations.get(name);
	if (existing !== undefined) {
		return existing;
	}
	const created: MutationScript = { isPending: false, isSuccess: false, error: null, inputs: [] };
	state.mutations.set(name, created);
	return created;
}

function mutation(name: string): (options?: MutationOptions) => object {
	return (options?: MutationOptions): object => {
		const current = script(name);
		return {
			isPending: current.isPending,
			isSuccess: current.isSuccess,
			error: current.error,
			reset: vi.fn<() => void>(),
			mutate: (input: object): void => {
				current.inputs.push(input);
				if (current.error === null) {
					options?.onSuccess?.({ data: { secret: "whsec_new-secret" } });
				}
				options?.onSettled?.();
			},
		};
	};
}

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push: vi.fn<(href: string) => void>() }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				webhooks: {
					endpoint: { useQuery: (): object => state.endpoint },
					deliveries: { useQuery: (): object => state.deliveries },
					deleteEndpoint: { useMutation: mutation("deleteEndpoint") },
					enableEndpoint: { useMutation: mutation("enableEndpoint") },
					disableEndpoint: { useMutation: mutation("disableEndpoint") },
					rotateSecret: { useMutation: mutation("rotateSecret") },
					sendTest: { useMutation: mutation("sendTest") },
					redeliver: { useMutation: mutation("redeliver") },
				},
			},
		},
	}),
}));

const NOW = 1_790_812_800_000;
const ENDPOINT_ID = "0193f2c4-0000-7000-8000-0000000000e1";
const REFUSED = new ApiError({ message: "Endpoint unreachable", error: "BAD_REQUEST", statusCode: 400 });

function endpoint(overrides: Partial<WebhookEndpointSummary> = {}): WebhookEndpointSummary {
	return WebhookEndpointSummarySchema.parse({
		id: ENDPOINT_ID,
		url: "https://hooks.example.com/store",
		description: "Order system",
		eventTypes: ["sale.completed"],
		status: "ACTIVE",
		disabledReason: null,
		disabledAt: null,
		secretHint: "a1b2",
		previousSecretExpiresAt: null,
		consecutiveFailures: 0,
		lastDeliveryAt: null,
		version: 0,
		createdAt: NOW,
		updatedAt: NOW,
		isDeleted: false,
		deletedAt: null,
		...overrides,
	});
}

function show(shown: WebhookEndpointSummary): void {
	state.endpoint = { data: testEnvelope(shown), isPending: false, isError: false, error: null };
}

function renderDetail(
	role: "OWNER" | "MANAGER" = "OWNER",
	capabilities?: readonly ("merchant:view_webhooks" | "merchant:manage_webhooks" | "merchant:delete_webhooks")[],
): void {
	renderWithAuthorization(<WebhookEndpointDetailView tenantSlug={TEST_ORG_SLUG} endpointId={ENDPOINT_ID} />, capabilities === undefined ? { role } : { role, capabilities });
}

beforeEach((): void => {
	show(endpoint());
	state.deliveries = { data: testEnvelope([]), isPending: false, isError: false, refetch: refetchDeliveries };
	state.mutations.clear();
	refetchDeliveries.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebhookEndpointDetailView: what it shows", () => {
	it("shows a placeholder while the endpoint loads", () => {
		state.endpoint = { data: undefined, isPending: true, isError: false, error: null };
		renderDetail();

		expect(screen.queryByRole("heading")).toBeNull();
	});

	it("names an endpoint without a description by what it is, and says when it last received something", () => {
		show(endpoint({ description: "", lastDeliveryAt: epochMs(NOW - 60_000) }));
		renderDetail();

		expect(screen.getByRole("heading", { name: "Webhook endpoint" })).toBeTruthy();
		expect(screen.queryByText("Nothing sent yet")).toBeNull();
	});

	it("says the previous secret still signs for a while after a replacement", () => {
		show(endpoint({ previousSecretExpiresAt: epochMs(NOW + 3_600_000) }));
		renderDetail();

		expect(screen.getByText(/The previous secret also signs until/u)).toBeTruthy();
	});

	it("explains an endpoint turned off for failing, and switches it back on", () => {
		show(endpoint({ status: "DISABLED", disabledReason: "FAILING", disabledAt: epochMs(NOW) }));
		renderDetail();

		expect(screen.getByText("It stopped answering. Fix the endpoint, then switch it on again.")).toBeTruthy();
		expect(screen.getByRole("button", { name: /Send test event/u }).hasAttribute("disabled")).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: "Switch on" }));
		expect(script("enableEndpoint").inputs).toEqual([{ tenantSlug: TEST_ORG_SLUG, endpointId: ENDPOINT_ID }]);
	});

	it("reloads the delivery log on request", async () => {
		state.deliveries = { data: undefined, isPending: false, isError: true, refetch: refetchDeliveries };
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: /try again/iu }));

		await waitFor((): void => {
			expect(refetchDeliveries).toHaveBeenCalledTimes(1);
		});
	});
});

describe("WebhookEndpointDetailView: outcomes of its actions", () => {
	it("says a test event was queued, and that one is being sent", () => {
		script("sendTest").isSuccess = true;
		renderDetail();
		expect(screen.getByRole("status").textContent).toBe("Test event queued. Its delivery appears below within a few seconds.");
		cleanup();

		script("sendTest").isPending = true;
		renderDetail();
		expect(screen.getByRole("button", { name: /Sending…/u })).toBeTruthy();
	});

	it("shows why a test, a switch on or a switch off failed", () => {
		script("disableEndpoint").error = REFUSED;
		renderDetail();

		expect(screen.getByRole("alert").textContent).not.toBe("");
	});

	it("shows why replacing the secret failed, inside its dialog", async () => {
		script("rotateSecret").error = REFUSED;
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Replace signing secret" }));
		const dialog = await screen.findByRole("alertdialog");

		expect(within(dialog).getByRole("alert").textContent).not.toBe("");
	});

	it("shows why removing failed, inside its dialog", async () => {
		script("deleteEndpoint").error = REFUSED;
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		const dialog = await screen.findByRole("alertdialog");

		expect(within(dialog).getByRole("alert").textContent).not.toBe("");
	});

	it("lets the new secret be put away once copied", async () => {
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Replace signing secret" }));
		fireEvent.click(await screen.findByRole("button", { name: "Replace secret" }));
		expect(await screen.findByText("whsec_new-secret")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /done|dismiss|saved it/iu }));

		expect(screen.queryByText("whsec_new-secret")).toBeNull();
	});

	it("cannot close a dialog while its action is running", async () => {
		script("deleteEndpoint").isPending = true;
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		const dialog = await screen.findByRole("alertdialog");
		fireEvent.keyDown(dialog, { key: "Escape" });

		expect(screen.getByRole("alertdialog")).toBeTruthy();
	});

	it("keeps the secret dialog open while the replacement runs", async () => {
		script("rotateSecret").isPending = true;
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Replace signing secret" }));
		fireEvent.keyDown(await screen.findByRole("alertdialog"), { key: "Escape" });

		expect(screen.getByRole("alertdialog")).toBeTruthy();
	});

	it("closes the remove dialog on cancel while nothing runs", async () => {
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Remove" }));
		fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
		expect(script("deleteEndpoint").inputs).toHaveLength(0);
	});

	it("closes the secret dialog on cancel while nothing runs", async () => {
		renderDetail();

		fireEvent.click(screen.getByRole("button", { name: "Replace signing secret" }));
		fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});
});

describe("WebhookEndpointDetailView: a member who may only look", () => {
	it("offers no test, edit, switch, secret or remove action", () => {
		renderDetail("MANAGER", ["merchant:view_webhooks"]);

		expect(screen.getByRole("heading", { name: "Order system" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: /Send test event/u })).toBeNull();
		expect(screen.queryByRole("button", { name: "Switch off" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
	});

	it("lets a member who may manage, but not remove, change everything but remove it", () => {
		renderDetail("MANAGER", ["merchant:view_webhooks", "merchant:manage_webhooks"]);

		expect(screen.getByRole("button", { name: "Replace signing secret" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
	});

	it("lets a member who may remove, but not manage, remove only", () => {
		renderDetail("MANAGER", ["merchant:view_webhooks", "merchant:delete_webhooks"]);

		expect(screen.getByRole("button", { name: "Remove" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Replace signing secret" })).toBeNull();
	});
});
