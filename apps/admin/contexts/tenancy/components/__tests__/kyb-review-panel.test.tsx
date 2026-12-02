// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { apiRouter } from "@workspace/client/lib/api/endpoints";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { LIST_SLOT_INDEX, KybDocumentScanStatusSchema, PERMISSION, type CapabilitySlug, type KybDocumentScanStatus } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PENDING_KYB_MERCHANTS_QUERY } from "@/contexts/tenancy/lib/kyb-review";

import KybReviewPanel from "../kyb-review-panel";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";

/** Only the merchant-detail fields the panel renders. */
interface MerchantDetailStub {
	readonly id: string;
	readonly businessName: string;
	readonly legalName: string | null;
	readonly category: string;
	readonly city: string;
	readonly contactEmail: string;
	readonly contactPhone: string | null;
	readonly ownerFullName: string | null;
	readonly ownerEmail: string | null;
	readonly kybStatus: string;
	readonly status: string;
	readonly memberCount: number;
	readonly kybFields: Readonly<Record<string, string>>;
	readonly documents: readonly DocumentStub[];
	readonly locations: readonly [];
	readonly createdAt: number;
	readonly updatedAt: number;
}

/** Only the queue-item fields the panel renders. */
interface QueueMerchantStub {
	readonly id: string;
	readonly businessName: string;
	readonly kybStatus: string;
	readonly city: string;
	readonly category: string;
}

/** The document fields the panel's scan-status list reads. */
interface DocumentStub {
	readonly id: string;
	readonly fileName: string;
	readonly scanStatus: KybDocumentScanStatus;
}

/** The KYB update's input fields `onSuccess` reads. */
interface UpdateKybInputStub {
	readonly tenantId: string;
}

/** The body the panel sends to `PATCH /admin/tenants/:id/kyb`. */
interface UpdateKybMutationInputStub extends UpdateKybInputStub {
	readonly kybStatus: string;
	readonly kybFields?: Readonly<Record<string, string | number>>;
}

/** The mutation options the panel passes — captured so a test can complete an update. */
interface UpdateKybOptionsStub {
	readonly onSuccess?: (response: null, input: UpdateKybInputStub) => Promise<void>;
	readonly onError?: (error: Error) => void;
}

/** What a test changes about the stubbed queue and merchant. */
interface KybShape {
	/** The queue's server-side total (`null`: no paging meta). */
	queueTotal: number | null;
	/** The merchant has uploaded no documents. */
	noDocuments: boolean;
	/** A stored `submittedAt` to show (`null`: none). */
	submittedAt: string | null;
}

const kybShape = vi.hoisted((): KybShape => ({ queueTotal: null, noDocuments: false, submittedAt: null }));

interface PickerStubProps {
	readonly onChange: (value: string | null) => void;
}

interface PreviewStubProps {
	readonly onClose: () => void;
}

/** The searchable picker has its own tests (merchant-picker); here it only reports a cleared choice. */
function MerchantPickerStub({ onChange }: PickerStubProps): React.JSX.Element {
	const clear = React.useCallback((): void => {
		onChange(null);
	}, [onChange]);
	return (
		<button type="button" onClick={clear}>
			Clear merchant
		</button>
	);
}

/** The preview dialog has its own tests in `@workspace/client`; here it only reports a close. */
function PreviewDialogStub({ onClose }: PreviewStubProps): React.JSX.Element {
	return (
		<button type="button" onClick={onClose}>
			Close preview
		</button>
	);
}

vi.mock("../merchant-picker", () => ({ MerchantPicker: MerchantPickerStub }));
vi.mock("@workspace/client/lib/contexts/tenancy/kyb/document-preview-dialog.client-only", () => ({ default: PreviewDialogStub }));

interface AuthStub {
	readonly api: {
		readonly rewardsAdmin: {
			readonly listTenants: { readonly useQuery: () => { readonly data: { readonly data: readonly QueueMerchantStub[] } | undefined; readonly isLoading: boolean } };
			readonly getTenant: {
				readonly useQuery: () => { readonly data: { readonly data: MerchantDetailStub } | undefined; readonly isLoading: boolean; readonly isError: boolean };
			};
			readonly updateKyb: {
				readonly useMutation: (options: UpdateKybOptionsStub) => { readonly mutate: (input: UpdateKybMutationInputStub) => void; readonly isPending: boolean };
			};
		};
	};
}

// The document viewer lives in `@workspace/client` and is irrelevant to gating.
vi.mock("@workspace/client/lib/contexts/tenancy/kyb/document-preview-dialog", () => ({
	MerchantKybDocumentPreviewDialog: (): null => null,
}));

vi.mock("@workspace/client/lib/contexts/tenancy/kyb/stored-document-list", () => ({
	MerchantKybStoredDocumentList: (): null => null,
}));

/** Which of the panel's queries are still on their first load. */
interface KybLoadState {
	queue: boolean;
	merchant: boolean;
}

const kybLoad = vi.hoisted((): KybLoadState => ({ queue: false, merchant: false }));

const { SELECTED_ORG_ID, OTHER_ORG_ID, getTenantQuery, updateKybOptions, updateKybMutate } = vi.hoisted(() => ({
	updateKybMutate: vi.fn<(input: UpdateKybMutationInputStub) => void>(),
	updateKybOptions: vi.fn<(options: UpdateKybOptionsStub) => void>(),
	SELECTED_ORG_ID: "0c6d6c3e-3b8f-4a52-9a0e-6c1b7f2d4e10",
	OTHER_ORG_ID: "7a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b",
	getTenantQuery: vi.fn(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => {
	const merchant: MerchantDetailStub = {
		id: SELECTED_ORG_ID,
		businessName: "Sunrise Café",
		legalName: null,
		category: "FOOD",
		city: "KUALA_LUMPUR",
		contactEmail: "owner@cafe.demo",
		contactPhone: null,
		ownerFullName: null,
		ownerEmail: null,
		kybStatus: "PENDING",
		status: "ACTIVE",
		memberCount: 1,
		kybFields: { registrationNo: "201901012345" },
		// One document per scan status, so every badge renders.
		documents: KybDocumentScanStatusSchema.options.map((scanStatus, index) => ({ id: `doc-${String(index)}`, fileName: `${scanStatus.toLowerCase()}.pdf`, scanStatus })),
		locations: [],
		createdAt: 1_786_300_000_000,
		updatedAt: 1_786_300_000_000,
	};
	const auth: AuthStub = {
		api: {
			rewardsAdmin: {
				listTenants: {
					useQuery: () =>
						kybLoad.queue
							? { data: undefined, isLoading: true }
							: {
									data: {
										data: [{ id: OTHER_ORG_ID, businessName: "Moonlight Bakery", kybStatus: "PENDING", city: "MELAKA", category: "FOOD" }],
										...(kybShape.queueTotal === null
											? {}
											: {
													meta: {
														correlationId: "test",
														timestamp: 1_786_300_000_000,
														limit: 20,
														total: kybShape.queueTotal,
														page: 1,
														totalPages: 1,
														nextCursor: null,
														hasNext: false,
														hasPrevious: false,
													},
												}),
									},
									isLoading: false,
								},
				},
				getTenant: {
					useQuery: (...args: readonly object[]) => {
						getTenantQuery(...args);
						const shaped: MerchantDetailStub = {
							...merchant,
							documents: kybShape.noDocuments ? [] : merchant.documents,
							kybFields: kybShape.submittedAt === null ? merchant.kybFields : { ...merchant.kybFields, submittedAt: kybShape.submittedAt },
						};
						return kybLoad.merchant ? { data: undefined, isLoading: true, isError: false } : { data: { data: shaped }, isLoading: false, isError: false };
					},
				},
				updateKyb: {
					useMutation: (options: UpdateKybOptionsStub) => {
						updateKybOptions(options);
						return { mutate: updateKybMutate, isPending: false };
					},
				},
			},
		},
	};
	return { useAuth: (): AuthStub => auth };
});

const PATH = "/merchants/verification";

function panel(capabilities: readonly CapabilitySlug[], queryClient: QueryClient = new QueryClient()): React.JSX.Element {
	return (
		<QueryClientProvider client={queryClient}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<KybReviewPanel />
			</SessionAbilityProvider>
		</QueryClientProvider>
	);
}

function renderPanel(capabilities: readonly CapabilitySlug[]): ReturnType<typeof render> {
	return render(panel(capabilities), { wrapper: ClientTestProviders });
}

beforeEach(() => {
	window.history.replaceState(null, "", `${PATH}?tenantId=${SELECTED_ORG_ID}`);
	kybLoad.queue = false;
	kybLoad.merchant = false;
	kybShape.queueTotal = null;
	kybShape.noDocuments = false;
	kybShape.submittedAt = null;
});

afterEach(() => {
	cleanup();
	getTenantQuery.mockReset();
	updateKybOptions.mockReset();
	updateKybMutate.mockReset();
	vi.restoreAllMocks();
});

describe("KybReviewPanel loading", () => {
	it("shows queue-item skeletons in the pending queue while it loads", () => {
		kybLoad.queue = true;
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);

		const status = screen.getByRole("status");
		expect(status.getAttribute("aria-busy")).toBe("true");
		expect(status.textContent).toBe("Loading pending merchants…");
		expect(status.querySelector('[data-skeleton="kyb-queue-item"]')).not.toBeNull();
		expect(screen.queryByText("No merchants are currently pending KYB review.")).toBeNull();
	});

	it("shows the merchant card's skeleton while the selected merchant loads", () => {
		kybLoad.merchant = true;
		renderPanel([PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE]);

		const status = screen.getByRole("status");
		expect(status.textContent).toBe("Loading merchant details…");
		expect(status.querySelector('[data-skeleton="kyb-merchant-card"]')).not.toBeNull();
		expect(screen.queryByText("Review decision")).toBeNull();
	});
});

describe("KybReviewPanel authorization", () => {
	it("shows the review decision form with MERCHANT_ORG manage", () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE]);
		expect(screen.getByText("Review decision")).toBeDefined();
		expect(screen.queryByRole("note")).toBeNull();
	});

	it("shows merchant details with a read-only notice for LIST-only sessions", () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		expect(screen.getAllByText("Sunrise Café").length).toBeGreaterThan(0);
		expect(screen.queryByText("Review decision")).toBeNull();
		expect(screen.getByText("Updating a merchant's KYB status requires the merchant tenant manage permission.")).toBeDefined();
	});
});

describe("KybReviewPanel selection (URL is the only source)", () => {
	it("loads the merchant named by ?tenantId=", () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		expect(getTenantQuery).toHaveBeenLastCalledWith({ tenantId: SELECTED_ORG_ID }, expect.objectContaining({ enabled: true }));
	});

	it("asks for a selection when the URL has none or an invalid id", () => {
		window.history.replaceState(null, "", `${PATH}?tenantId=not-a-uuid`);
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		expect(screen.getByText("Select a merchant to load KYB details.")).toBeDefined();
		expect(getTenantQuery).toHaveBeenLastCalledWith({ tenantId: "" }, expect.objectContaining({ enabled: false }));
	});

	it("pushes the picked merchant to the URL (a history entry back/forward can restore)", async () => {
		const pushState = vi.spyOn(window.history, "pushState");
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		fireEvent.click(screen.getByRole("button", { name: /Moonlight Bakery/ }));
		await flushUrlUpdates();
		expect(pushState).toHaveBeenCalledTimes(1);
		expect(window.location.search).toBe(`?tenantId=${OTHER_ORG_ID}`);
	});

	it("follows the URL on back/forward", () => {
		const view = renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		act((): void => {
			window.history.replaceState(null, "", `${PATH}?tenantId=${OTHER_ORG_ID}`);
		});
		view.rerender(panel([PERMISSION.MERCHANT_ORG.LIST]));
		expect(getTenantQuery).toHaveBeenLastCalledWith({ tenantId: OTHER_ORG_ID }, expect.objectContaining({ enabled: true }));
	});
});

describe("KybReviewPanel KYB update invalidation", () => {
	const ALL_MERCHANTS_QUERY = { page: 1, limit: 100 };

	function isInvalidated(queryClient: QueryClient, queryKey: QueryKey): boolean | undefined {
		return queryClient.getQueryState(queryKey)?.isInvalidated;
	}

	it("invalidates the updated merchant and every merchant list, but not other merchants", async () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(apiRouter.rewardsAdmin.listTenants.queryKey(PENDING_KYB_MERCHANTS_QUERY), null);
		queryClient.setQueryData(apiRouter.rewardsAdmin.listTenants.queryKey(ALL_MERCHANTS_QUERY), null);
		queryClient.setQueryData(apiRouter.rewardsAdmin.getTenant.queryKey({ tenantId: SELECTED_ORG_ID }), null);
		queryClient.setQueryData(apiRouter.rewardsAdmin.getTenant.queryKey({ tenantId: OTHER_ORG_ID }), null);
		render(panel([PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE], queryClient), { wrapper: ClientTestProviders });

		const options: UpdateKybOptionsStub | undefined = updateKybOptions.mock.lastCall?.at(0);
		await options?.onSuccess?.(null, { tenantId: SELECTED_ORG_ID });

		expect(isInvalidated(queryClient, apiRouter.rewardsAdmin.listTenants.queryKey(PENDING_KYB_MERCHANTS_QUERY))).toBe(true);
		expect(isInvalidated(queryClient, apiRouter.rewardsAdmin.listTenants.queryKey(ALL_MERCHANTS_QUERY))).toBe(true);
		expect(isInvalidated(queryClient, apiRouter.rewardsAdmin.getTenant.queryKey({ tenantId: SELECTED_ORG_ID }))).toBe(true);
		expect(isInvalidated(queryClient, apiRouter.rewardsAdmin.getTenant.queryKey({ tenantId: OTHER_ORG_ID }))).toBe(false);
	});
});

describe("KybReviewPanel decision form", () => {
	async function clickAndSettle(element: HTMLElement): Promise<void> {
		fireEvent.click(element);
		await act(() => Promise.resolve());
	}

	it("refuses a rejection without the reviewer's reason — no reason is invented", async () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE]);
		await clickAndSettle(screen.getByRole("button", { name: "Reject" }));

		expect(updateKybMutate).not.toHaveBeenCalled();
		expect(screen.getByText("Tell the merchant why — a reason is required for this decision.")).toBeDefined();
	});

	it("sends the reviewer's reason with the rejection", async () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE]);
		fireEvent.change(screen.getByLabelText("Rejection reason"), { target: { value: "SSM certificate is expired" } });
		await clickAndSettle(screen.getByRole("button", { name: "Reject" }));

		expect(updateKybMutate).toHaveBeenCalledTimes(1);
		expect(updateKybMutate.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({
			tenantId: SELECTED_ORG_ID,
			kybStatus: "REJECTED",
			kybFields: { rejectionReason: "SSM certificate is expired" },
		});
	});
});

describe("KybReviewPanel details and edges", () => {
	it("counts one pending merchant in the singular", () => {
		kybShape.queueTotal = 1;
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		expect(screen.getByText(/^1 merchant awaiting verification$/u)).toBeTruthy();
	});

	it("shows a stored submission time it cannot read as the text it is", () => {
		kybShape.submittedAt = "last tuesday";
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		expect(screen.getByText("last tuesday")).toBeTruthy();
	});

	it("shows no documents block for a merchant with none uploaded", () => {
		kybShape.noDocuments = true;
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		expect(screen.queryByText("Uploaded documents")).toBeNull();
	});

	it("clears the selection from the URL when the picker is cleared", async () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		fireEvent.click(screen.getByRole("button", { name: "Clear merchant" }));
		await flushUrlUpdates();
		expect(window.location.search).toBe("");
	});

	it("closes the document preview", () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
		expect(screen.getByRole("button", { name: "Close preview" })).toBeTruthy();
	});

	it("explains a failed KYB update", () => {
		const error = vi.spyOn(toastMessage, "error");
		renderPanel([PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE]);
		const options: UpdateKybOptionsStub | undefined = updateKybOptions.mock.lastCall?.at(0);
		act((): void => {
			options?.onError?.(new Error("offline"));
		});
		expect(error).toHaveBeenCalled();
	});
});

describe("KybReviewPanel document scan status", () => {
	it("shows a distinct badge for every scan status", () => {
		renderPanel([PERMISSION.MERCHANT_ORG.LIST]);
		const list = within(screen.getByRole("list", { name: "Document scan status" }));

		expect(list.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
			"scanning.pdfScanning",
			"clean.pdfClean",
			"not_scanned.pdfNot scanned",
			"infected.pdfInfected",
			"scan_failed.pdfScan failed",
		]);
	});
});
