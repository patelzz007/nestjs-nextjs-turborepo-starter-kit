// @vitest-environment jsdom
// The KYB panel's merchant card in detail — its locations, its submitted data and its documents (view, download,
// view the source) — with the document list stood in for by a probe whose buttons call the panel's handlers.
// (kyb-review-panel.test.tsx covers the queue, the URL selection and the decision.)
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, type MerchantKybDocumentRecord } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import KybReviewPanel from "../kyb-review-panel";

interface PreviewProps {
	readonly preview: { readonly fileName: string; readonly viewUrl: string; readonly downloadUrl: string } | null;
}

interface DocumentListProps {
	readonly documents: readonly MerchantKybDocumentRecord[];
	readonly onView?: (document: MerchantKybDocumentRecord) => void;
	readonly onDownload?: (document: MerchantKybDocumentRecord) => void;
	readonly onViewSource?: (document: MerchantKybDocumentRecord) => void;
}

interface PanelState {
	merchant: object | undefined;
	isError: boolean;
	queue: readonly object[];
	queueTotal: number;
	/** What the document URL request answers: a URL, none (still scanning), or a refusal. */
	documentUrl: string | null | Error;
	readonly intervals: (number | false)[];
}

const state = vi.hoisted((): PanelState => ({ merchant: undefined, isError: false, queue: [], queueTotal: 0, documentUrl: null, intervals: [] }));
const { triggerBrowserDownload, openExternalDocument } = vi.hoisted(() => ({
	triggerBrowserDownload: vi.fn<(url: string, fileName: string) => void>(),
	openExternalDocument: vi.fn<(url: string) => void>(),
}));

vi.mock("@workspace/client/lib/storage/browser-download", () => ({ triggerBrowserDownload }));
vi.mock("@workspace/client/lib/contexts/tenancy/kyb/document-utils", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/client/lib/contexts/tenancy/kyb/document-utils")>()),
	openExternalDocument,
}));
vi.mock("@workspace/client/lib/contexts/tenancy/kyb/document-preview-dialog", () => ({
	MerchantKybDocumentPreviewDialog: ({ preview }: PreviewProps): React.JSX.Element | null => (preview === null ? null : <p>Previewing {preview.fileName}</p>),
}));
/** One of the probe's buttons: runs `onPress` with the first listed document, as the real list's row actions do. */
function DocumentButton({
	label,
	document,
	onPress,
}: {
	readonly label: string;
	readonly document: MerchantKybDocumentRecord | undefined;
	readonly onPress: ((document: MerchantKybDocumentRecord) => void) | undefined;
}): React.JSX.Element {
	const handleClick = React.useCallback((): void => {
		if (document !== undefined) {
			onPress?.(document);
		}
	}, [document, onPress]);
	return (
		<button type="button" onClick={handleClick}>
			{label}
		</button>
	);
}

vi.mock("@workspace/client/lib/contexts/tenancy/kyb/stored-document-list", () => ({
	MerchantKybStoredDocumentList: ({ documents, onView, onDownload, onViewSource }: DocumentListProps): React.JSX.Element => {
		const [document] = documents;
		return (
			<div>
				<DocumentButton label="View document" document={document} onPress={onView} />
				<DocumentButton label="Download document" document={document} onPress={onDownload} />
				<DocumentButton label="View source" document={document} onPress={onViewSource} />
			</div>
		);
	},
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			rewardsAdmin: {
				listTenants: {
					useQuery: (): object => ({
						data: {
							data: state.queue,
							meta: { correlationId: "c", timestamp: 0, page: 1, limit: 20, total: state.queueTotal, totalPages: 1, hasNext: false, hasPrevious: false, nextCursor: null },
						},
						isLoading: false,
					}),
				},
				getTenant: {
					useQuery: (
						_input: object,
						options: { readonly refetchInterval: (query: { readonly state: { readonly data: { readonly data: object } | undefined } }) => number | false },
					): object => {
						state.intervals.push(options.refetchInterval({ state: { data: state.merchant === undefined ? undefined : { data: state.merchant } } }));
						return { data: state.merchant === undefined ? undefined : { data: state.merchant }, isLoading: false, isError: state.isError };
					},
				},
				updateKyb: { useMutation: (): object => ({ mutate: vi.fn(), isPending: false }) },
				downloadTenantDocument: {
					fetchOrThrow: async (): Promise<object> => {
						await Promise.resolve();
						if (state.documentUrl instanceof Error) {
							throw state.documentUrl;
						}
						return { data: { downloadUrl: state.documentUrl } };
					},
				},
			},
		},
	}),
}));

const TENANT_ID = "0c6d6c3e-3b8f-4a52-9a0e-6c1b7f2d4e10";

function location(fields: object): object {
	return {
		id: "0c6d6c3e-3b8f-4a52-9a0e-6c1b7f2d4e20",
		tenantId: TENANT_ID,
		name: "KLCC",
		code: "KLCC-01",
		addressText: "Level 2, Suria KLCC",
		city: "KUALA_LUMPUR",
		contactPhone: "+60123456789",
		status: "ACTIVE",
		rejectionReason: null,
		isPrimary: true,
		...fields,
	};
}

function merchant(fields: object = {}): object {
	return {
		id: TENANT_ID,
		businessName: "Sunrise Café",
		legalName: "Sunrise Café Sdn Bhd",
		category: "FOOD",
		city: "KUALA_LUMPUR",
		contactEmail: "owner@cafe.demo",
		contactPhone: "+60111111111",
		ownerFullName: "Siti",
		ownerEmail: "siti@cafe.demo",
		kybStatus: "ACTION_REQUIRED",
		status: "ACTIVE",
		memberCount: 3,
		kybFields: { registrationNo: "201901012345", submittedAt: "1786300000000", reviewedAt: "", employees: 12, address: { line1: "Jalan 1" }, partner: null },
		documents: [{ id: "doc-1", fileName: "ssm.pdf", mimeType: "application/pdf", scanStatus: "SCANNING" }],
		locations: [
			location({}),
			location({
				id: "0c6d6c3e-3b8f-4a52-9a0e-6c1b7f2d4e21",
				name: "Bangsar",
				code: "BGS-01",
				isPrimary: false,
				status: "PENDING_APPROVAL",
				addressText: null,
				city: null,
				contactPhone: "",
			}),
			location({ id: "0c6d6c3e-3b8f-4a52-9a0e-6c1b7f2d4e22", name: "Old Klang Road", code: "OKR-01", isPrimary: false, status: "REJECTED", rejectionReason: "No signage" }),
			location({ id: "0c6d6c3e-3b8f-4a52-9a0e-6c1b7f2d4e23", name: "Shah Alam", code: "SA-01", isPrimary: false, status: "INACTIVE", rejectionReason: "" }),
		],
		createdAt: 1_786_300_000_000,
		updatedAt: 1_786_300_000_000,
		...fields,
	};
}

function renderPanel(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={[PERMISSION.MERCHANT_ORG.LIST]} namespace="platform">
				<KybReviewPanel />
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

async function press(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
		await Promise.resolve();
		await Promise.resolve();
	});
}

beforeEach((): void => {
	window.history.replaceState(null, "", `/merchants/verification?tenantId=${TENANT_ID}`);
	state.merchant = merchant();
	state.isError = false;
	state.queue = [];
	state.queueTotal = 0;
	state.documentUrl = "https://files.example/ssm.pdf";
	state.intervals.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe("KybReviewPanel merchant card", () => {
	it("checks again every 5 seconds while a document is still being scanned", () => {
		renderPanel();
		expect(state.intervals.at(-1)).toBe(5_000);
		cleanup();

		state.merchant = merchant({ documents: [{ id: "doc-1", fileName: "ssm.pdf", mimeType: "application/pdf", scanStatus: "CLEAN" }] });
		renderPanel();
		expect(state.intervals.at(-1)).toBe(false);
	});

	it("lists each store with its state, address, phone and why it was rejected", () => {
		renderPanel();

		expect(screen.getByText("Primary")).toBeTruthy();
		expect(screen.getByText("Pending review")).toBeTruthy();
		expect(screen.getByText("Rejection reason: No signage")).toBeTruthy();
		expect(screen.getByText("Inactive")).toBeTruthy();
		expect(screen.getByText("No address provided")).toBeTruthy();
		expect(screen.getAllByText("+60123456789")).toHaveLength(3);
	});

	it("shows the submitted data in words: dates read as dates, numbers and objects as they are, empties as a dash", () => {
		renderPanel();

		// The registration number belongs to the decision form, not the read-only fields.
		expect(screen.queryByText("SSM / registration number")).toBeNull();
		expect(screen.getByText("Submitted at")).toBeTruthy();
		expect(screen.queryByText("1786300000000")).toBeNull();
		expect(screen.getByText("Employees")).toBeTruthy();
		expect(screen.getByText("12")).toBeTruthy();
		expect(screen.getByText('{"line1":"Jalan 1"}')).toBeTruthy();
		expect(screen.getAllByText("—").length).toBeGreaterThan(0);
	});

	it("says when nothing was submitted, no store exists, or no legal name was given", () => {
		state.merchant = merchant({ kybFields: null, locations: [], legalName: null, kybStatus: "APPROVED" });
		renderPanel();

		expect(screen.getByText("No KYB payload has been submitted yet.")).toBeTruthy();
		expect(screen.getByText("No store locations have been submitted yet.")).toBeTruthy();
		expect(screen.getByText("Legal name not provided")).toBeTruthy();
	});

	it("says when the merchant could not be loaded, and counts a queue longer than its first page", () => {
		state.merchant = undefined;
		state.isError = true;
		state.queue = [{ id: "7a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b", businessName: "Moonlight Bakery", kybStatus: "REJECTED", city: "MELAKA", category: "FOOD" }];
		state.queueTotal = 3;
		renderPanel();

		expect(screen.getByText("Could not load merchant details. Check the tenant ID and try again.")).toBeTruthy();
		expect(screen.getByText(/3 merchants awaiting verification — showing the oldest 1/u)).toBeTruthy();
	});
});

describe("KybReviewPanel documents", () => {
	it("previews a document, downloads it and opens its source", async () => {
		renderPanel();

		await press("View document");
		expect(screen.getByText("Previewing ssm.pdf")).toBeTruthy();
		await press("Download document");
		expect(triggerBrowserDownload).toHaveBeenCalledWith("https://files.example/ssm.pdf", "ssm.pdf");
		await press("View source");
		expect(openExternalDocument).toHaveBeenCalledWith("https://files.example/ssm.pdf");
	});

	it("says a document is unavailable while it has no file to show", async () => {
		const unavailable = vi.spyOn(toastMessage, "error");
		state.documentUrl = null;
		renderPanel();

		await press("View document");
		await press("Download document");
		await press("View source");

		expect(unavailable).toHaveBeenCalledTimes(3);
		expect(unavailable).toHaveBeenCalledWith({ title: "Document unavailable", description: "This document is still scanning or was rejected." });
		expect(triggerBrowserDownload).not.toHaveBeenCalled();
	});

	it("says why a document could not be opened", async () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.documentUrl = new ApiError({ message: "File not found", error: "NOT_FOUND", statusCode: 404 });
		renderPanel();

		await press("View document");
		await press("Download document");
		await press("View source");

		expect(failed.mock.calls.map(([toast]) => toast.title)).toEqual(["Preview failed", "Download failed", "View source failed"]);
		expect(within(document.body).queryByText("Previewing ssm.pdf")).toBeNull();
	});
});
