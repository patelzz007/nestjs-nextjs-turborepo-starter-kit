// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { WebhookEndpointSummarySchema, type WebhookEndpointSummary } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WebhookEndpointEditView } from "@/contexts/webhooks/components/webhook-endpoint-edit-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { testEnvelope } from "@/testing/envelope";

/** What the endpoint query and the save mutation report on the next render. */
interface EditState {
	endpoint: object;
	isSaving: boolean;
	saveError: Error | null;
}

const state = vi.hoisted((): EditState => ({ endpoint: {}, isSaving: false, saveError: null }));
const { save } = vi.hoisted(() => ({ save: vi.fn<(input: object) => void>() }));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push: vi.fn<(href: string) => void>() }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				webhooks: {
					endpoint: { useQuery: (): object => state.endpoint },
					updateEndpoint: { useMutation: (): object => ({ mutate: save, isPending: state.isSaving, error: state.saveError }) },
				},
			},
		},
	}),
}));

const NOW = 1_790_812_800_000;
const ENDPOINT_ID = "0193f2c4-0000-7000-8000-0000000000e1";

const ENDPOINT: WebhookEndpointSummary = WebhookEndpointSummarySchema.parse({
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
});

function renderEdit(): void {
	renderWithAuthorization(<WebhookEndpointEditView tenantSlug={TEST_ORG_SLUG} endpointId={ENDPOINT_ID} />, { role: "OWNER" });
}

beforeEach((): void => {
	state.endpoint = { data: testEnvelope(ENDPOINT), isPending: false };
	state.isSaving = false;
	state.saveError = null;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebhookEndpointEditView states", () => {
	it("draws a placeholder while the endpoint loads", () => {
		state.endpoint = { data: undefined, isPending: true };
		renderEdit();

		expect(screen.queryByRole("form", { name: "Edit endpoint" })).toBeNull();
	});

	it("says the endpoint is gone and links back to the list", () => {
		state.endpoint = { data: undefined, isPending: false };
		renderEdit();

		expect(screen.getByRole("heading", { name: "Endpoint not found" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to webhooks" }).getAttribute("href")).toBe(`/t/${TEST_ORG_SLUG}/webhooks`);
	});

	it("saves nothing while the address is invalid", () => {
		renderEdit();

		fireEvent.change(screen.getByLabelText("Endpoint URL"), { target: { value: "not a url" } });
		fireEvent.submit(screen.getByRole("form", { name: "Edit endpoint" }));

		expect(screen.getByRole("button", { name: "Save changes" }).hasAttribute("disabled")).toBe(true);
		expect(save).not.toHaveBeenCalled();
	});

	it("shows the save in flight, then why it failed", () => {
		state.isSaving = true;
		renderEdit();
		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
		cleanup();

		state.isSaving = false;
		state.saveError = new ApiError({ message: "That address is not allowed", error: "BAD_REQUEST", statusCode: 400 });
		renderEdit();
		expect(screen.getByRole("alert").textContent).not.toBe("");
	});
});
