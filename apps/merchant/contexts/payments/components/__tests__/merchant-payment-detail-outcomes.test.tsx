// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import type { PaymentIntentResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantPaymentDetailPageView } from "@/contexts/payments/components/merchant-payment-detail-page-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { paymentFixture } from "@/testing/payments";

/** The payment query's refresh rule, as the page hands it to TanStack Query. */
interface QueryOptions {
	readonly refetchInterval: (query: { readonly state: { readonly data: { readonly data: { readonly status: string } } | undefined } }) => number | false;
}

interface RefundOptions {
	readonly onSuccess: (response: { readonly data: { readonly payment: PaymentIntentResponse; readonly outcome: "refunded" | "pending" } }) => void;
}

interface OutcomeState {
	query: object;
	refundError: Error | null;
	outcome: "refunded" | "pending";
}

const state = vi.hoisted((): OutcomeState => ({ query: {}, refundError: null, outcome: "refunded" }));
const { queryOptions, toastSuccess, toastError } = vi.hoisted(() => ({
	queryOptions: vi.fn<(options: QueryOptions) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description: string }) => void>(),
}));

vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess, error: toastError } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenantPayments: {
				payment: {
					useQuery: (_input: object, options: QueryOptions): object => {
						queryOptions(options);
						return state.query;
					},
				},
				refundPayment: {
					useMutation: (options: RefundOptions): object => ({
						isPending: false,
						error: state.refundError,
						mutate: (): void => {
							if (state.refundError === null) {
								options.onSuccess({ data: { payment: paymentFixture({ status: "REFUNDED", refundable: false, checkoutUrl: null }), outcome: state.outcome } });
							}
						},
					}),
				},
			},
		},
	}),
}));

const PAID = paymentFixture({ status: "PAID", refundable: true, checkoutUrl: null });

function show(payment: PaymentIntentResponse): void {
	state.query = { data: { data: payment }, isError: false, error: null };
}

function renderPage(): void {
	renderWithAuthorization(<MerchantPaymentDetailPageView tenantSlug={TEST_ORG_SLUG} paymentId={PAID.id} />, { role: "OWNER" });
}

function refund(): void {
	fireEvent.click(screen.getByRole("button", { name: "Refund" }));
	fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Refund payment" }));
}

beforeEach((): void => {
	show(PAID);
	state.refundError = null;
	state.outcome = "refunded";
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantPaymentDetailPageView: loading", () => {
	it("re-reads a payment every five seconds only while it waits for the customer", () => {
		renderPage();
		const [options] = queryOptions.mock.lastCall ?? [];
		const every = (status: string | undefined): number | false =>
			options?.refetchInterval({ state: { data: status === undefined ? undefined : { data: { status } } } }) ?? false;

		expect(every("PENDING")).toBe(5_000);
		expect(every("PAID")).toBe(false);
		expect(every(undefined)).toBe(false);
	});

	it("shows a placeholder until the payment arrives, and the reason when it cannot load", () => {
		state.query = { data: undefined, isError: false, error: null };
		renderPage();
		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
		cleanup();

		state.query = { data: undefined, isError: true, error: new ApiError({ message: "Down", error: "INTERNAL", statusCode: 500 }) };
		renderPage();
		expect(screen.getByText("Couldn't load this payment.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "All payments" })).toBeTruthy();
	});
});

describe("MerchantPaymentDetailPageView: refunds", () => {
	it("says the payment was refunded", () => {
		renderPage();

		refund();

		expect(toastSuccess).toHaveBeenCalledWith({ title: "Payment refunded", description: "The customer gets the money back through the way they paid." });
	});

	it("says a refund the gateway still processes was requested", () => {
		state.outcome = "pending";
		renderPage();

		refund();

		expect(toastSuccess).toHaveBeenCalledWith({ title: "Refund requested", description: "The gateway is processing it; this page shows it once it's done." });
	});

	it("shows why a refund was not made, inside its dialog", () => {
		state.refundError = new ApiError({ message: "Insufficient balance", error: "BAD_REQUEST", statusCode: 400 });
		renderPage();

		refund();

		expect(within(screen.getByRole("alertdialog")).getByRole("alert").textContent).not.toBe("");
	});

	it("closes the refund dialog on cancel", async () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Refund" }));
		fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));

		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
	});
});

describe("MerchantPaymentDetailPageView: the checkout link", () => {
	const writeText = vi.fn<(text: string) => Promise<void>>();

	beforeEach((): void => {
		show(paymentFixture());
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	});

	it("copies the link and confirms it", async () => {
		writeText.mockResolvedValue(undefined);
		renderPage();

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
			await Promise.resolve();
		});

		expect(writeText).toHaveBeenCalledWith(paymentFixture().checkoutUrl);
		expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy();
	});

	it("asks the merchant to copy the link by hand when the browser refuses", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

		await waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith({ title: "Link not copied", description: "Select the link and copy it yourself." });
		});
	});
});
