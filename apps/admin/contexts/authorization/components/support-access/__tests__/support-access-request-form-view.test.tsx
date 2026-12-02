// @vitest-environment jsdom
// The support access request form as staff use it: every grant length and access level offered by name, a merchant
// asked for before anything is sent, and a filled request sent as the shared contract, after which the form clears.
// The merchant picker is a probe: it searches the API and has its own suite.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SupportAccessGrantRequestInput } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { SupportAccessRequestForm } from "../support-access-request-form";

const TENANT_ID = "0199a1b2-0000-7000-8000-000000000001";

interface PickerProbeProps {
	readonly id: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
}

/** Stands in for the merchant search: one press picks the fixture merchant. */
function PickerProbe({ id, value, onChange }: PickerProbeProps): React.JSX.Element {
	const pick = React.useCallback((): void => {
		onChange(TENANT_ID);
	}, [onChange]);
	return <button id={id} type="button" aria-label={value === "" ? "Pick a merchant" : "Merchant picked"} onClick={pick} />;
}

vi.mock("@/contexts/tenancy", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/tenancy")>()),
	MerchantPicker: PickerProbe,
}));

afterEach((): void => {
	cleanup();
});

describe("SupportAccessRequestForm", () => {
	installJsdomUiShims();

	it("offers every grant length and access level by name", () => {
		render(<SupportAccessRequestForm isPending={false} onRequest={vi.fn<(request: SupportAccessGrantRequestInput) => Promise<void>>()} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("combobox", { name: "For" }).textContent).toContain("1 hour");
		expect(screen.getByRole("combobox", { name: "Access" }).textContent).toContain("Read only");
		fireEvent.click(screen.getByRole("combobox", { name: "For" }));
		expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["30 minutes", "1 hour", "2 hours", "4 hours", "8 hours"]);
	});

	it("asks for a merchant before sending anything", async () => {
		const onRequest = vi.fn<(request: SupportAccessGrantRequestInput) => Promise<void>>();
		render(<SupportAccessRequestForm isPending={false} onRequest={onRequest} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Request access" }));

		expect(await screen.findByText("Choose a merchant.")).toBeTruthy();
		expect(onRequest).not.toHaveBeenCalled();
	});

	it("sends a filled request as the shared contract, then clears the form", async () => {
		const onRequest = vi.fn<(request: SupportAccessGrantRequestInput) => Promise<void>>().mockResolvedValue(undefined);
		render(<SupportAccessRequestForm isPending={false} onRequest={onRequest} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Pick a merchant" }));
		fireEvent.change(screen.getByLabelText("Reason (the owner sees it)"), { target: { value: "Investigating ticket SUP-9" } });
		fireEvent.change(screen.getByLabelText("Support ticket (optional)"), { target: { value: "SUP-9" } });
		fireEvent.blur(screen.getByLabelText("Support ticket (optional)"));
		fireEvent.click(screen.getByRole("button", { name: "Request access" }));

		await waitFor((): void => {
			expect(onRequest).toHaveBeenCalledWith({ tenantId: TENANT_ID, mode: "READ_ONLY", durationMinutes: 60, reason: "Investigating ticket SUP-9", ticketRef: "SUP-9" });
		});
		await waitFor((): void => {
			expect(screen.getByRole("button", { name: "Pick a merchant" })).toBeTruthy();
		});
	});

	it("holds the request button while one is on its way", () => {
		render(<SupportAccessRequestForm isPending onRequest={vi.fn<(request: SupportAccessGrantRequestInput) => Promise<void>>()} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Request access" })).toHaveProperty("disabled", true);
	});
});
