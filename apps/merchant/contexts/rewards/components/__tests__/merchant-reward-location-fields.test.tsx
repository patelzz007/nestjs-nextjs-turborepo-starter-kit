// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TenantContextResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MerchantRewardLocationFields } from "@/contexts/rewards/components/merchant-reward-location-fields";
import { useRewardEditorForm, type RewardEditorInput } from "@/contexts/rewards/lib/reward-editor-form";
import { TenantContextProvider } from "@/features/tenant-context/facade";
import { TEST_ORG_SLUG } from "@/testing/authorization";
import { testEnvelope } from "@/testing/envelope";
import { TestQueryClientProvider } from "@/testing/query-client";
import { contextQueryState, tenantContextFixture, STORE_A_LOCATION, TWO_STORE_CONTEXT, type ContextQueryState } from "@/testing/tenant-context";
import { STORE_A, STORE_B } from "@/testing/terminals";

const { contextQuery } = vi.hoisted(() => ({
	contextQuery: vi.fn<() => ContextQueryState>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { tenants: { context: { useQuery: contextQuery } } } }),
}));

/** jsdom has no ResizeObserver; base-ui tolerates its absence, stub to be safe. */
class ResizeObserverStub {
	public observe(): void {
		return;
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

const ALL_LOCATIONS_DEFAULTS: RewardEditorInput = {
	rewardType: "DISCOUNT",
	title: "",
	description: "",
	imageFileIds: [],
	rewardValue: "0",
	freeItemName: "",
	freeItemSku: "",
	minPurchase: "",
	termsConditions: "",
	startDate: "2026-11-01",
	expiryDate: "2026-11-30",
	quantityTotal: "100",
	maxClaimsPerUser: 1,
	locationScopeType: "ALL_LOCATIONS",
	locationIds: [],
	audienceType: "EVERYONE",
	audienceCustomerIds: [],
	minimumTier: "BRONZE",
};

/** This section never saves. */
function ignoreSave(): void {
	return undefined;
}

/** The editor's real form, around the section that owns the store fields; the chosen ids and a submit show its state. */
function LocationFieldsHarness({ defaults }: { readonly defaults: RewardEditorInput }): React.JSX.Element {
	const { editor, submit } = useRewardEditorForm<null>({ defaultValues: defaults, defaultMeta: null, onValid: ignoreSave });
	const handleSubmit = React.useCallback((): void => {
		void submit(null);
	}, [submit]);
	return (
		<>
			<MerchantRewardLocationFields editor={editor} />
			<pre data-testid="store-ids">{(editor.values.locationIds ?? []).join(",")}</pre>
			<button type="button" onClick={handleSubmit}>
				Check
			</button>
		</>
	);
}

function renderLocationFields(context: TenantContextResponse, defaults: RewardEditorInput = ALL_LOCATIONS_DEFAULTS): void {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	contextQuery.mockReturnValue(contextQueryState(context));
	render(
		<TestQueryClientProvider>
			<TenantContextProvider tenantSlug={TEST_ORG_SLUG} initialLocationId={null} initialTenantContext={testEnvelope(context)}>
				<LocationFieldsHarness defaults={defaults} />
			</TenantContextProvider>
		</TestQueryClientProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

afterEach((): void => {
	cleanup();
	contextQuery.mockReset();
	vi.unstubAllGlobals();
});

describe("MerchantRewardLocationFields", () => {
	it("offers all stores or some stores as two choices, starting on all stores with no store picker", (): void => {
		renderLocationFields(TWO_STORE_CONTEXT);
		expect(screen.getByRole("radio", { name: /All stores/u }).getAttribute("aria-checked")).toBe("true");
		expect(screen.getByRole("radio", { name: /Only some stores/u }).getAttribute("aria-checked")).toBe("false");
		expect(screen.queryByRole("checkbox")).toBeNull();
	});

	it("reveals a checkbox per store once only some stores are chosen", (): void => {
		renderLocationFields(TWO_STORE_CONTEXT);
		act((): void => {
			fireEvent.click(screen.getByRole("radio", { name: /Only some stores/u }));
		});
		expect(screen.getByRole("radio", { name: /Only some stores/u }).getAttribute("aria-checked")).toBe("true");
		expect(screen.getByRole("checkbox", { name: STORE_A.name })).toBeTruthy();
		expect(screen.getByRole("checkbox", { name: STORE_B.name })).toBeTruthy();
	});

	it("ticks and unticks stores, and forgets them when going back to all stores", (): void => {
		renderLocationFields(TWO_STORE_CONTEXT);
		fireEvent.click(screen.getByRole("radio", { name: /Only some stores/u }));

		fireEvent.click(screen.getByRole("checkbox", { name: STORE_A.name }));
		fireEvent.click(screen.getByRole("checkbox", { name: STORE_B.name }));
		expect(screen.getByTestId("store-ids").textContent).toBe(`${STORE_A.id},${STORE_B.id}`);
		fireEvent.click(screen.getByRole("checkbox", { name: STORE_A.name }));
		expect(screen.getByTestId("store-ids").textContent).toBe(STORE_B.id);

		fireEvent.click(screen.getByRole("radio", { name: /All stores/u }));
		expect(screen.getByTestId("store-ids").textContent).toBe("");
	});

	it("asks for at least one store when only some are chosen", async (): Promise<void> => {
		renderLocationFields(TWO_STORE_CONTEXT, { ...ALL_LOCATIONS_DEFAULTS, locationScopeType: "SELECTED" });

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Check" }));
			await Promise.resolve();
		});

		expect(screen.getByRole("alert").textContent).not.toBe("");
	});

	it("shows a store's address under its name", (): void => {
		const withAddress = { ...TWO_STORE_CONTEXT, locations: TWO_STORE_CONTEXT.locations.map((location) => ({ ...location, addressText: `${location.name} street` })) };
		renderLocationFields(withAddress, { ...ALL_LOCATIONS_DEFAULTS, locationScopeType: "SELECTED" });

		expect(screen.getByText(`${STORE_A.name} street`)).toBeTruthy();
	});

	it("starts on all stores when the draft has no store choice yet", (): void => {
		renderLocationFields(TWO_STORE_CONTEXT, { ...ALL_LOCATIONS_DEFAULTS, locationScopeType: undefined, locationIds: undefined });

		expect(screen.getByRole("radio", { name: /All stores/u }).getAttribute("aria-checked")).toBe("true");
	});

	it("renders nothing for a single-store tenant", (): void => {
		renderLocationFields(tenantContextFixture({ locations: [STORE_A_LOCATION] }));
		expect(screen.queryByRole("radiogroup")).toBeNull();
	});
});
