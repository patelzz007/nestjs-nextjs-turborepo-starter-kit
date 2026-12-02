// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BROADCAST_CLAIMED_WITHIN_MAX_DAYS, BROADCAST_CLAIMED_WITHIN_MIN_DAYS, epochMs, type BroadcastAudiencePreview, type TenantCustomerEntry } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CustomerPickerOption, CustomerPickerProps } from "@/components/merchant-ui/customer-picker";
import { BroadcastRecipientsFields, toBroadcastCustomerOption } from "@/contexts/notifications/components/broadcast-recipients-fields";
import { emptyBroadcastComposerValues, type BroadcastComposerValues } from "@/contexts/notifications/lib/broadcast-composer";
import { TEST_ORG_SLUG } from "@/testing/authorization";
import { chooseOption } from "@/testing/select";

interface FieldsState {
	preview: BroadcastAudiencePreview | undefined;
	/** The store's customers, or `undefined` while the first page loads. */
	customers: readonly TenantCustomerEntry[] | undefined;
}

const state = vi.hoisted((): FieldsState => ({ preview: undefined, customers: [] }));
const { previewRequests, customerQueries, picker } = vi.hoisted(() => ({
	previewRequests: vi.fn<(input: object) => void>(),
	customerQueries: vi.fn<(input: object) => void>(),
	picker: vi.fn<(props: CustomerPickerProps) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenantNotifications: {
				broadcastCustomers: {
					useQuery: (input: object): object => {
						customerQueries(input);
						return state.customers === undefined
							? { data: undefined, isPending: true, isError: false }
							: { data: { data: state.customers }, isPending: false, isError: false };
					},
				},
				broadcastAudiencePreview: { useMutation: (): object => ({ mutate: previewRequests, data: state.preview === undefined ? undefined : { data: state.preview } }) },
			},
		},
	}),
}));
// Debounces wait for the person to stop typing; here every change counts at once.
vi.mock("@workspace/ui/hooks/use-debounced-value", () => ({ useDebouncedValue: <TValue,>(value: TValue): TValue => value }));
// The picker has its own suite: here it is a probe, so the fields' wiring to it can be driven directly.
vi.mock("@/components/merchant-ui/customer-picker", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/components/merchant-ui/customer-picker")>()),
	CustomerPicker: (props: CustomerPickerProps): React.JSX.Element => {
		picker(props);
		return <p>picker with {props.selected.map((option) => option.fullName).join(", ")}</p>;
	},
}));

const ADA: TenantCustomerEntry = {
	userId: "0199a1b2-0000-7000-8000-0000000000c1",
	fullName: "Ada",
	maskedEmail: "a***@example.com",
	firstClaimedAt: epochMs(Date.UTC(2026, 0, 1)),
	lastClaimedAt: epochMs(Date.UTC(2026, 9, 3)),
	claimCount: 1,
	lastRedeemedAt: null,
	unreachableReason: null,
};
const SAVED: CustomerPickerOption = { userId: "0199a1b2-0000-7000-8000-0000000000c2", fullName: "Saved Grace", maskedEmail: null, detail: "", unavailableReason: null };
const UNKNOWN_ID = "0199a1b2-0000-7000-8000-0000000000c3";

/** The fields inside a form that keeps their values, as the composer does. */
function Harness({
	initial,
	initialCustomers = [],
}: {
	readonly initial: BroadcastComposerValues;
	readonly initialCustomers?: readonly CustomerPickerOption[];
}): React.JSX.Element {
	const [values, setValues] = React.useState(initial);
	const handleChange = React.useCallback((patch: Partial<BroadcastComposerValues>): void => {
		setValues((current) => ({ ...current, ...patch }));
	}, []);
	return (
		<>
			<BroadcastRecipientsFields
				tenantSlug={TEST_ORG_SLUG}
				values={values}
				onChange={handleChange}
				initialCustomers={initialCustomers}
				errorMessage={undefined}
				disabled={false}
			/>
			<pre data-testid="values">{JSON.stringify({ recipients: values.recipients, days: values.claimedWithinDays, redeemed: values.redeemed, ids: values.customerIds })}</pre>
		</>
	);
}

function shown(): string {
	return screen.getByTestId("values").textContent;
}

function pickerProps(): CustomerPickerProps {
	const [props] = picker.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the picker was not rendered");
	}
	return props;
}

const EMPTY = emptyBroadcastComposerValues("2026-11-23");

beforeEach((): void => {
	state.preview = undefined;
	state.customers = [ADA];
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("toBroadcastCustomerOption", () => {
	it("says how often and when a customer last claimed, and why one cannot be reached", () => {
		expect(toBroadcastCustomerOption(ADA)).toEqual({
			userId: ADA.userId,
			fullName: "Ada",
			maskedEmail: "a***@example.com",
			detail: "Claimed once · last 3 Oct 2026",
			unavailableReason: null,
		});
		expect(toBroadcastCustomerOption({ ...ADA, claimCount: 4, unreachableReason: "banned" })).toMatchObject({
			detail: "Claimed 4 times · last 3 Oct 2026",
			unavailableReason: "Banned",
		});
	});
});

describe("BroadcastRecipientsFields: all customers", () => {
	it("keeps the claimed-within days inside the allowed range, and ignores what is not a whole number", () => {
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });
		const days = screen.getByLabelText("Claimed in the last (days)");

		fireEvent.change(days, { target: { value: "0" } });
		expect(shown()).toContain(`"days":${String(BROADCAST_CLAIMED_WITHIN_MIN_DAYS)}`);
		fireEvent.change(days, { target: { value: "99999" } });
		expect(shown()).toContain(`"days":${String(BROADCAST_CLAIMED_WITHIN_MAX_DAYS)}`);
		fireEvent.change(days, { target: { value: "30" } });
		fireEvent.change(days, { target: { value: "2.5" } });
		expect(shown()).toContain('"days":30');
	});

	it("narrows to customers who redeemed", async () => {
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });

		await chooseOption("Redeemed", "Only customers who redeemed");

		expect(shown()).toContain('"redeemed":"redeemed"');
	});

	it("counts who will get it, and who is left out and why, as the audience changes", () => {
		state.preview = {
			eligible: 128,
			linked: 134,
			leftOut: [
				{ reason: "no-consent", count: 4 },
				{ reason: "banned", count: 2 },
				{ reason: "left", count: 0 },
			],
		};
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("status").textContent).toBe("128 customers will get this. 6 left out (4 opted out, 2 banned).");
		expect(previewRequests).toHaveBeenCalledWith(expect.objectContaining({ tenantSlug: TEST_ORG_SLUG }));
	});

	it("speaks of one customer in the singular and names no one left out when none is", () => {
		state.preview = { eligible: 1, linked: 1, leftOut: [] };
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("status").textContent).toBe("1 customer will get this.");
	});

	it("shows no count before the first answer", () => {
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("status")).toBeNull();
	});
});

describe("BroadcastRecipientsFields: customers picked by hand", () => {
	it("offers no one to pick while the customers load", () => {
		state.customers = undefined;
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("radio", { name: /Customers I pick/u }));

		expect(pickerProps().options).toEqual([]);
		state.customers = [];
	});

	it("switches to picking, searches by what is typed, and adds and removes customers", () => {
		render(<Harness initial={EMPTY} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("radio", { name: /Customers I pick/u }));
		expect(shown()).toContain('"recipients":"chosen-customers"');
		expect(customerQueries).toHaveBeenLastCalledWith({ tenantSlug: TEST_ORG_SLUG, page: 1, limit: 20 });

		act((): void => {
			pickerProps().onSearchChange("  ad ");
		});
		expect(customerQueries).toHaveBeenLastCalledWith({ tenantSlug: TEST_ORG_SLUG, page: 1, limit: 20, search: "ad" });

		const [adaOption] = pickerProps().options;
		if (adaOption === undefined) {
			throw new Error("no option offered");
		}
		act((): void => {
			pickerProps().onAdd(adaOption);
		});
		act((): void => {
			pickerProps().onAdd(adaOption);
		});
		expect(shown()).toContain(`"ids":["${ADA.userId}"]`);
		expect(screen.getByText("picker with Ada")).toBeTruthy();

		act((): void => {
			pickerProps().onRemove(ADA.userId);
		});
		expect(shown()).toContain('"ids":[]');
	});

	it("names customers already on a draft, and a customer nothing is known about as 'Customer'", () => {
		render(<Harness initial={{ ...EMPTY, recipients: "chosen-customers", customerIds: [SAVED.userId, UNKNOWN_ID] }} initialCustomers={[SAVED]} />, {
			wrapper: UiKitTestProviders,
		});

		expect(screen.getByText("picker with Saved Grace, Customer")).toBeTruthy();
	});
});
