// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import {
	epochMs,
	MAX_WEBHOOK_ENDPOINTS_PER_TENANT,
	MERCHANT_CAPABILITY,
	WebhookEndpointSummarySchema,
	type MerchantCapability,
	type WebhookEndpointSummary,
} from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WebhooksPageView } from "@/contexts/webhooks/components/webhooks-page-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { testEnvelope } from "@/testing/envelope";

interface MutationScript {
	isPending: boolean;
	error: Error | null;
}

interface PageState {
	endpoints: object;
	deliveries: object;
	create: MutationScript;
}

const state = vi.hoisted((): PageState => ({ endpoints: {}, deliveries: {}, create: { isPending: false, error: null } }));
const { refetchDeliveries, createCalls, resetCreate } = vi.hoisted(() => ({
	refetchDeliveries: vi.fn<() => Promise<void>>(),
	createCalls: vi.fn<(input: object) => void>(),
	resetCreate: vi.fn<() => void>(),
}));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push: vi.fn<(href: string) => void>() }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				webhooks: {
					endpoints: { useQuery: (): object => state.endpoints },
					deliveries: { useQuery: (): object => state.deliveries },
					createEndpoint: {
						useMutation: (options: { readonly onSuccess: (response: { readonly data: { readonly secret: string } }) => void }): object => ({
							...state.create,
							reset: resetCreate,
							mutate: (input: object): void => {
								createCalls(input);
								if (state.create.error === null) {
									options.onSuccess({ data: { secret: "whsec_brand-new" } });
								}
							},
						}),
					},
					redeliver: { useMutation: (): object => ({ isPending: false, error: null, mutate: vi.fn<(input: object) => void>() }) },
				},
			},
		},
	}),
}));

const NOW = 1_790_812_800_000;

function endpoint(index: number): WebhookEndpointSummary {
	return WebhookEndpointSummarySchema.parse({
		id: `0193f2c4-0000-7000-8000-${String(index).padStart(12, "0")}`,
		url: `https://hooks.example.com/${String(index)}`,
		description: `Endpoint ${String(index)}`,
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
	});
}

function listing(endpoints: readonly WebhookEndpointSummary[]): object {
	return { data: testEnvelope([...endpoints]), isPending: false, isError: false, error: null };
}

/** As the owner, or as a manager granted exactly `capabilities`. */
function renderPage(capabilities?: readonly MerchantCapability[]): void {
	renderWithAuthorization(<WebhooksPageView tenantSlug={TEST_ORG_SLUG} />, capabilities === undefined ? { role: "OWNER" } : { role: "MANAGER", capabilities });
}

/** Opens the add form, fills a valid endpoint and submits it. */
function addEndpoint(): void {
	fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
	fireEvent.change(screen.getByLabelText(/address|url/iu), { target: { value: "https://hooks.example.com/new" } });
	fireEvent.click(screen.getByRole("checkbox", { name: /sale\.completed|sale completed/iu }));
	fireEvent.click(screen.getAllByRole("button", { name: "Add endpoint" }).at(-1) ?? document.body);
}

beforeEach((): void => {
	state.endpoints = listing([endpoint(1)]);
	state.deliveries = { data: testEnvelope([]), isPending: false, isError: false, refetch: refetchDeliveries };
	state.create = { isPending: false, error: null };
	refetchDeliveries.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebhooksPageView: the endpoint list", () => {
	it("sums up an endpoint with no description, several events and a reason it is off", () => {
		state.endpoints = listing([
			{ ...endpoint(2), description: "", eventTypes: ["sale.completed", "claim.redeemed"], status: "DISABLED", disabledReason: "MANUAL", disabledAt: epochMs(NOW) },
		]);
		renderPage();

		const summary = screen.getByText(/2 events/u);
		expect(summary.textContent.startsWith("2 events · ")).toBe(true);
	});

	it("adds nothing while the new endpoint's address is missing", () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
		const form = screen.getAllByRole("button", { name: "Add endpoint" }).at(-1)?.closest("form");
		if (form !== null && form !== undefined) {
			fireEvent.submit(form);
		}

		expect(createCalls).not.toHaveBeenCalled();
	});

	it("shows a placeholder while the endpoints load", () => {
		state.endpoints = { data: undefined, isPending: true, isError: false, error: null };
		renderPage();

		expect(screen.queryByRole("link", { name: /Endpoint 1/u })).toBeNull();
	});

	it("says why the endpoints could not be loaded", () => {
		state.endpoints = { data: undefined, isPending: false, isError: true, error: new ApiError({ message: "Down", error: "INTERNAL", statusCode: 500 }) };
		renderPage();

		expect(screen.getByRole("alert").textContent).toBe("Couldn't load your endpoints.");
	});

	it("offers no new endpoint once the business has the most allowed", () => {
		state.endpoints = listing(Array.from({ length: MAX_WEBHOOK_ENDPOINTS_PER_TENANT }, (_unused, index): WebhookEndpointSummary => endpoint(index + 1)));
		renderPage();

		expect(screen.getByText(`You have the most endpoints allowed (${String(MAX_WEBHOOK_ENDPOINTS_PER_TENANT)}). Remove one to add another.`)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Add endpoint" })).toBeNull();
	});

	it("reloads the delivery log on request", async () => {
		state.deliveries = { data: undefined, isPending: false, isError: true, refetch: refetchDeliveries };
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: /try again/iu }));

		await waitFor((): void => {
			expect(refetchDeliveries).toHaveBeenCalledTimes(1);
		});
	});

	it("offers no add button to a member who may only look, even with no endpoints", () => {
		state.endpoints = listing([]);
		renderPage([MERCHANT_CAPABILITY.viewWebhooks]);

		expect(screen.getByText("No endpoints yet")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Add endpoint" })).toBeNull();
	});
});

describe("WebhooksPageView: adding an endpoint", () => {
	it("shows the new secret once, and puts it away when done", () => {
		renderPage();

		addEndpoint();

		expect(createCalls).toHaveBeenCalledWith(expect.objectContaining({ tenantSlug: TEST_ORG_SLUG, url: "https://hooks.example.com/new" }));
		expect(screen.getByText("whsec_brand-new")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /done|dismiss|saved it/iu }));
		expect(screen.queryByText("whsec_brand-new")).toBeNull();
	});

	it("says why an endpoint could not be added, and keeps the form", () => {
		state.create = { isPending: false, error: new ApiError({ message: "Address not allowed", error: "BAD_REQUEST", statusCode: 400 }) };
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));

		expect(screen.getByRole("alert").textContent).not.toBe("");
		expect(screen.getByRole("heading", { name: "Add an endpoint" })).toBeTruthy();
	});

	it("shows its progress while adding", () => {
		state.create = { isPending: true, error: null };
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));

		expect(screen.getByRole("button", { name: "Adding…" }).hasAttribute("disabled")).toBe(true);
	});

	it("drops what was typed on cancel", () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Add endpoint" }));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

		expect(screen.queryByRole("heading", { name: "Add an endpoint" })).toBeNull();
		expect(resetCreate).toHaveBeenCalledTimes(1);
	});
});
