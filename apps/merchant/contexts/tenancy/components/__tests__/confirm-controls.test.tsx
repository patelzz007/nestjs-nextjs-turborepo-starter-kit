// @vitest-environment jsdom
// Two inline ask-then-act controls: banning a customer from a redemption, and leaving a tenant. Each asks first, then
// calls its mutation; the stubbed mutation answers as the API would (`outcome`), so both paths run.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface MutationCallbacks {
	readonly onSuccess?: () => Promise<void> | void;
	readonly onError?: (error: Error) => void;
}

interface Script {
	outcome: "success" | "error";
	readonly calls: object[];
	readonly push: (href: string) => void;
}

const script = vi.hoisted((): Script => ({ outcome: "success", calls: [], push: vi.fn<(href: string) => void>() }));

function mutationOf(callbacks: MutationCallbacks): { readonly mutate: (input: object) => void; readonly isPending: boolean } {
	return {
		mutate: (input: object): void => {
			script.calls.push(input);
			if (script.outcome === "success") {
				void callbacks.onSuccess?.();
			} else {
				callbacks.onError?.(new Error("The API refused it."));
			}
		},
		isPending: false,
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { tenants: { banCustomer: { useMutation: mutationOf }, leaveTenant: { useMutation: mutationOf } } } }),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): { readonly push: (href: string) => void } => ({ push: script.push }) }));

const { BanCustomerControl } = await import("../customer-bans/ban-customer-control");
const { LeaveTenantButton } = await import("../lifecycle/leave-tenant-button");

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

beforeEach(() => {
	script.outcome = "success";
	script.calls.length = 0;
	vi.spyOn(toastMessage, "success").mockReturnValue("toast");
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("BanCustomerControl", () => {
	it("asks why, bans with the trimmed reason, and confirms", async () => {
		render(<BanCustomerControl tenantSlug="acme" redemptionId="r-1" />, { wrapper: Providers });
		fireEvent.click(screen.getByRole("button", { name: "Ban this customer" }));
		fireEvent.change(screen.getByLabelText(/Why is this customer banned/u), { target: { value: "  Abuse  " } });
		fireEvent.click(screen.getByRole("button", { name: "Ban customer" }));

		expect(script.calls).toEqual([{ tenantSlug: "acme", redemptionId: "r-1", reason: "Abuse" }]);
		await waitFor(() => {
			expect(toastMessage.success).toHaveBeenCalledWith(expect.objectContaining({ title: "Customer banned" }));
		});
	});

	it("shows the API's refusal, and can be cancelled", () => {
		script.outcome = "error";
		render(<BanCustomerControl tenantSlug="acme" redemptionId="r-1" />, { wrapper: Providers });
		fireEvent.click(screen.getByRole("button", { name: "Ban this customer" }));
		fireEvent.change(screen.getByLabelText(/Why is this customer banned/u), { target: { value: "Abuse" } });
		fireEvent.click(screen.getByRole("button", { name: "Ban customer" }));

		expect(screen.getByRole("alert")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(screen.getByRole("button", { name: "Ban this customer" })).toBeTruthy();
	});
});

describe("LeaveTenantButton", () => {
	it("asks once, leaves, and returns to the app root", async () => {
		render(<LeaveTenantButton tenantSlug="acme" tenantName="Acme Coffee" />, { wrapper: Providers });
		fireEvent.click(screen.getByRole("button", { name: "Leave this tenant" }));
		fireEvent.click(screen.getByRole("button", { name: "Leave tenant" }));

		expect(script.calls).toEqual([{ tenantSlug: "acme" }]);
		await waitFor(() => {
			expect(script.push).toHaveBeenCalled();
		});
	});

	it("shows the API's refusal, and stays on request", () => {
		script.outcome = "error";
		render(<LeaveTenantButton tenantSlug="acme" tenantName="Acme Coffee" />, { wrapper: Providers });
		fireEvent.click(screen.getByRole("button", { name: "Leave this tenant" }));
		fireEvent.click(screen.getByRole("button", { name: "Leave tenant" }));

		expect(screen.getByRole("alert")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Stay" }));
		expect(screen.getByRole("button", { name: "Leave this tenant" })).toBeTruthy();
	});
});
