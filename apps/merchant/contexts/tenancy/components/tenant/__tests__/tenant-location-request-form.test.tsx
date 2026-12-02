// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { LocationResponseSchema, type LocationResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LocationRequestForm } from "@/contexts/tenancy/components/tenant/tenant-location-request-form";
import { TEST_ORG_SLUG } from "@/testing/authorization";
import { locationFixture } from "@/testing/tenant-context";
import { STORE_A } from "@/testing/terminals";

interface MutationOptions {
	readonly onSuccess: () => void;
	readonly onError: (error: Error) => void;
}

/** Whether the next save succeeds or the API refuses it. */
interface Outcome {
	current: "ok" | "fail";
}

const scripts = vi.hoisted(() => ({
	outcome: ((): Outcome => ({ current: "ok" }))(),
	create: vi.fn<(input: object) => void>(),
	update: vi.fn<(input: object) => void>(),
}));

const REFUSED = new ApiError({ message: "Name taken", error: "CONFLICT", statusCode: 409 });

function scriptedMutation(record: (input: object) => void): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutate: (input: object): void => {
			record(input);
			if (scripts.outcome.current === "ok") {
				options.onSuccess();
			} else {
				options.onError(REFUSED);
			}
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: { tenants: { locations: { create: { useMutation: scriptedMutation(scripts.create) }, update: { useMutation: scriptedMutation(scripts.update) } } } },
	}),
}));

const REJECTED: LocationResponse = LocationResponseSchema.parse({
	...locationFixture(STORE_A, "REJECTED"),
	addressText: "1 Jalan Ampang",
	contactPhone: "+60312345678",
	rejectionReason: "Blurry licence",
});

function fill(name: string, address: string, phone: string): void {
	fireEvent.change(screen.getByLabelText("Store name"), { target: { value: name } });
	fireEvent.change(screen.getByLabelText("Address"), { target: { value: address } });
	fireEvent.change(screen.getByLabelText("Contact phone (optional)"), { target: { value: phone } });
}

function submit(): void {
	const form = screen.getByLabelText("Store name").closest("form");
	if (form !== null) {
		fireEvent.submit(form);
	}
}

beforeEach((): void => {
	scripts.outcome.current = "ok";
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("LocationRequestForm: a new store", () => {
	it("sends the details for approval, leaving out a blank phone, and reports success", () => {
		const onSuccess = vi.fn<() => void>();
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="create" onSuccess={onSuccess} />, { wrapper: UiKitTestProviders });

		fill("Bangsar", "2 Jalan Telawi", "   ");
		submit();

		expect(scripts.create).toHaveBeenCalledWith({ tenantSlug: TEST_ORG_SLUG, name: "Bangsar", addressText: "2 Jalan Telawi" });
		expect(onSuccess).toHaveBeenCalledTimes(1);
		expect(screen.getByRole("button", { name: "Submit for approval" })).toBeTruthy();
	});

	it("keeps a phone, trimmed", () => {
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="create" />, { wrapper: UiKitTestProviders });

		fill("Bangsar", "2 Jalan Telawi", " +60312345678 ");
		submit();

		expect(scripts.create).toHaveBeenCalledWith(expect.objectContaining({ contactPhone: "+60312345678" }));
	});

	it("says in words what is wrong with the details, never the raw validation output", () => {
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="create" />, { wrapper: UiKitTestProviders });

		fill("", "", "");
		submit();

		const message = screen.getByText(/./u, { selector: "p.text-destructive" }).textContent;
		expect(message).not.toMatch(/^\s*[[{]/u);
		expect(message).not.toContain('"code"');
		expect(scripts.create).not.toHaveBeenCalled();
	});

	it("shows why the API refused the store", () => {
		scripts.outcome.current = "fail";
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="create" />, { wrapper: UiKitTestProviders });

		fill("Bangsar", "2 Jalan Telawi", "");
		submit();

		expect(screen.getByText(resolveAuthErrorMessage(REFUSED))).toBeTruthy();
	});
});

describe("LocationRequestForm: a rejected store sent again", () => {
	it("starts from the store's details and updates that store", () => {
		const onCancel = vi.fn<() => void>();
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="resubmit" location={REJECTED} onCancel={onCancel} />, { wrapper: UiKitTestProviders });

		expect(screen.getByLabelText("Store name")).toHaveProperty("value", STORE_A.name);
		expect(screen.getByLabelText("Address")).toHaveProperty("value", "1 Jalan Ampang");
		submit();

		expect(scripts.update).toHaveBeenCalledWith({
			tenantSlug: TEST_ORG_SLUG,
			locationId: REJECTED.id,
			name: STORE_A.name,
			addressText: "1 Jalan Ampang",
			contactPhone: "+60312345678",
		});
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onCancel).toHaveBeenCalledTimes(1);
	});

	it("shows why the API refused the resubmission", () => {
		scripts.outcome.current = "fail";
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="resubmit" location={REJECTED} />, { wrapper: UiKitTestProviders });

		submit();

		expect(screen.getByText(resolveAuthErrorMessage(REFUSED))).toBeTruthy();
	});

	it("refuses to resubmit without a store", () => {
		render(<LocationRequestForm tenantSlug={TEST_ORG_SLUG} mode="resubmit" />, { wrapper: UiKitTestProviders });

		fill("Bangsar", "2 Jalan Telawi", "");
		submit();

		expect(screen.getByText("Missing store to resubmit.")).toBeTruthy();
		expect(scripts.update).not.toHaveBeenCalled();
	});
});
