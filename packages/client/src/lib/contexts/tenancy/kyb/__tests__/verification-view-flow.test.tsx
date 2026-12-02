// @vitest-environment jsdom
// The business verification form, step by step: each step validates before it moves on, Back returns, the
// documents step submits through `submitMerchantKyb` (stubbed — its uploads are multipart-submit.test.ts's), and
// the documents on file can be viewed, downloaded or opened at their source.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { epochMs, type Envelope, type MerchantKybDocumentRecord, type MerchantKybProfileResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type { JSX, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { envelopeFixture } from "../../../../../testing/auth-fixtures";
import { FileProcessingError } from "../../../../storage/direct-upload";
import type { MerchantKybDocumentPreviewState } from "../document-preview-dialog";
import { MerchantKybVerificationView } from "../verification-view";

interface DownloadAnswer {
	readonly data: { readonly downloadUrl: string | null };
}

/** The refetch rule the view gives its profile query. */
type RefetchInterval = (query: { readonly state: { readonly data: Envelope<MerchantKybProfileResponse> | undefined } }) => number | false;

const mocks = vi.hoisted(() => ({
	profile: vi.fn<() => Envelope<MerchantKybProfileResponse> | undefined>(),
	refetchIntervals: new Array<RefetchInterval>(),
	downloadDocument: vi.fn<(input: { readonly documentId: string; readonly disposition: string }) => Promise<DownloadAnswer>>(),
	submit: vi.fn<(...args: readonly object[]) => Promise<MerchantKybProfileResponse>>(),
	triggerBrowserDownload: vi.fn<(url: string, fileName: string) => void>(),
	openExternalDocument: vi.fn<(url: string) => void>(),
}));

vi.mock("../../../identity/index", async (importOriginal) => {
	const api = {
		tenants: {
			kyb: {
				get: {
					useQuery: (
						_input: object,
						options: { readonly refetchInterval: RefetchInterval },
					): { readonly data: Envelope<MerchantKybProfileResponse> | undefined; readonly isLoading: boolean } => {
						mocks.refetchIntervals.push(options.refetchInterval);
						return { data: mocks.profile(), isLoading: false };
					},
				},
				downloadDocument: { fetchOrThrow: mocks.downloadDocument },
			},
		},
	};
	return { ...(await importOriginal<typeof import("../../../identity/index")>()), useAuth: (): { readonly api: typeof api } => ({ api }) };
});

vi.mock("../multipart", () => ({ submitMerchantKyb: mocks.submit }));
vi.mock("../../../../storage/browser-download", () => ({ triggerBrowserDownload: mocks.triggerBrowserDownload }));
vi.mock("../document-utils", async (importOriginal) => ({
	...(await importOriginal<typeof import("../document-utils")>()),
	openExternalDocument: mocks.openExternalDocument,
}));
/** Stands in for the preview dialog: the preview's links, and its close button. */
function PreviewProbe({ preview, onClose }: { readonly preview: MerchantKybDocumentPreviewState | null; readonly onClose: () => void }): JSX.Element | null {
	return preview === null ? null : (
		<div>
			<p data-testid="preview">{`${preview.fileName} ${preview.viewUrl} ${preview.downloadUrl}`}</p>
			<button type="button" onClick={onClose}>
				Close preview
			</button>
		</div>
	);
}

vi.mock("../document-preview-dialog.client-only", () => ({ default: PreviewProbe }));

const TENANT_SLUG = "acme-coffee";

const CLEAN_DOCUMENT: MerchantKybDocumentRecord = {
	id: "0193f2c4-0000-7000-8000-0000000000d1",
	fileName: "ssm.pdf",
	mimeType: "application/pdf",
	sizeBytes: 2_048,
	scanStatus: "CLEAN",
	uploadedAt: epochMs(0),
};

const PROFILE: MerchantKybProfileResponse = {
	tenantId: "0193f2c4-0000-7000-8000-000000000001",
	businessName: "Acme Coffee",
	legalName: null,
	addressText: null,
	contactPhone: null,
	contactEmail: "owner@acme.example",
	city: "KUALA_LUMPUR",
	kybStatus: "PENDING",
	kybFields: null,
	documents: [CLEAN_DOCUMENT],
	status: "ONBOARDING",
};

function Providers({ children }: { readonly children: ReactNode }): JSX.Element {
	return (
		<QueryClientProvider client={new QueryClient()}>
			<UiKitTestProviders>{children}</UiKitTestProviders>
		</QueryClientProvider>
	);
}

function renderView(profile: MerchantKybProfileResponse, canEdit = true): void {
	mocks.profile.mockReturnValue(envelopeFixture(profile));
	render(<MerchantKybVerificationView tenantSlug={TENANT_SLUG} canEdit={canEdit} />, { wrapper: Providers });
}

function type(label: string, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function continueStep(): void {
	fireEvent.click(screen.getByRole("button", { name: "Continue" }));
}

function fillBusiness(): void {
	type("Registered legal name", "Acme Coffee Sdn Bhd");
	type("Business address", "1 Jalan Ampang");
	type("Contact phone", "+60312345678");
}

function fillRegistration(): void {
	type("SSM / registration number", "202601000001");
	type("Tax ID", "C1234567890");
	type("Primary document type", "SSM certificate");
}

function addDocument(): void {
	const input = document.querySelector<HTMLInputElement>('input[type="file"]');
	if (input === null) {
		throw new Error("No file input");
	}
	fireEvent.change(input, { target: { files: [new File(["%PDF-1.7"], "cert.pdf", { type: "application/pdf" })] } });
}

/** Fills every step and lands on the documents step. */
function reachDocuments(): void {
	fillBusiness();
	continueStep();
	fillRegistration();
	continueStep();
}

beforeEach((): void => {
	mocks.refetchIntervals.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantKybVerificationView — the update steps", () => {
	it("lists no documents on file before any were uploaded", () => {
		renderView({ ...PROFILE, documents: [] });

		expect(screen.queryByText("Documents on file")).toBeNull();
	});

	it("asks a first submission for its details, and polls only while a document is scanning", () => {
		renderView(PROFILE);

		expect(screen.getByText("Complete your business verification by submitting the details and documents below.")).toBeTruthy();
		const refetchInterval = mocks.refetchIntervals.at(0);
		expect(refetchInterval?.({ state: { data: envelopeFixture({ ...PROFILE, documents: [{ ...CLEAN_DOCUMENT, scanStatus: "SCANNING" }] }) } })).toBe(5_000);
		expect(refetchInterval?.({ state: { data: envelopeFixture(PROFILE) } })).toBe(false);
		expect(refetchInterval?.({ state: { data: undefined } })).toBe(false);
	});

	it("stops on the first invalid business detail, then moves on once they are filled", () => {
		renderView(PROFILE);
		fillBusiness();
		type("Contact phone", "123");

		continueStep();
		expect(screen.getByRole("alert").textContent).not.toBe("");
		expect(screen.getByLabelText("Business name")).toBeTruthy();

		type("Contact phone", "+60312345678");
		continueStep();

		expect(screen.getByLabelText("SSM / registration number")).toBeTruthy();
	});

	it("stops on an invalid registration detail, and goes Back from each step", () => {
		renderView(PROFILE);
		fillBusiness();
		continueStep();
		fillRegistration();
		type("Tax ID", "C".repeat(101));

		continueStep();
		expect(screen.getByRole("alert").textContent).not.toBe("");

		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByLabelText("Business name")).toBeTruthy();

		continueStep();
		type("Tax ID", "C1234567890");
		continueStep();
		expect(screen.getByRole("button", { name: "Upload business registration documents" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByLabelText("SSM / registration number")).toBeTruthy();
	});

	it("needs a document before it submits", () => {
		renderView(PROFILE);
		reachDocuments();

		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));

		expect(screen.getByText("Upload at least one business registration document.")).toBeTruthy();
		expect(mocks.submit).not.toHaveBeenCalled();
	});

	it("submits the details with the documents and confirms they are being scanned", async () => {
		mocks.submit.mockResolvedValue({ ...PROFILE, legalName: "Acme Coffee Sdn Bhd" });
		renderView(PROFILE);
		reachDocuments();
		addDocument();

		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));

		expect(await screen.findByText("Your submission has been updated. Documents are being scanned before review.")).toBeTruthy();
		expect(mocks.submit).toHaveBeenCalledWith(
			expect.anything(),
			TENANT_SLUG,
			expect.objectContaining({ registrationNo: "202601000001" }),
			expect.any(Array),
			expect.any(AbortSignal),
		);
		expect(screen.getByLabelText("Business name")).toBeTruthy();
	});

	it("confirms a resubmission of a rejected verification as sent for review", async () => {
		mocks.submit.mockResolvedValue(PROFILE);
		renderView({ ...PROFILE, kybStatus: "REJECTED", kybFields: { rejectionReason: "The SSM certificate is expired." } });

		expect(screen.getByText("The SSM certificate is expired.")).toBeTruthy();
		expect(screen.getByText("Update your business details and documents, then resubmit for review.")).toBeTruthy();
		reachDocuments();
		addDocument();
		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));

		expect(await screen.findByText("Business verification updated. Our team will review your details.")).toBeTruthy();
	});

	it("cancels the scan wait when the page is left mid-upload, and reports nothing afterwards", async () => {
		let fail: (error: Error) => void = (): void => undefined;
		mocks.submit.mockImplementation(
			(...args: readonly object[]): Promise<MerchantKybProfileResponse> =>
				new Promise((_resolve, reject): void => {
					fail = reject;
					expect(args.at(-1)).toBeInstanceOf(AbortSignal);
				}),
		);
		renderView(PROFILE);
		reachDocuments();
		addDocument();
		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
		await waitFor((): void => {
			expect(mocks.submit).toHaveBeenCalledTimes(1);
		});

		cleanup();
		fail(new Error("aborted"));
		await Promise.resolve();

		expect(screen.queryByText("aborted")).toBeNull();
	});

	it("explains a document the scan blocked, and any other failure in the API's words", async () => {
		mocks.submit.mockRejectedValueOnce(new FileProcessingError("timeout", "still scanning"));
		renderView({ ...PROFILE, kybFields: { submittedAt: 1 } });
		expect(screen.getByText(/Your submission is under review/u)).toBeTruthy();
		reachDocuments();
		addDocument();

		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
		expect(await screen.findByText("A document is still being checked. Try again in a moment.")).toBeTruthy();

		mocks.submit.mockRejectedValueOnce(new Error("Network down"));
		fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
		await waitFor((): void => {
			expect(screen.queryByText("A document is still being checked. Try again in a moment.")).toBeNull();
		});
		expect(screen.getByRole("alert").textContent).not.toBe("");
	});
});

describe("MerchantKybVerificationView — documents on file", () => {
	it("previews a document with its view and download links", async () => {
		mocks.downloadDocument.mockImplementation(({ disposition }) => Promise.resolve({ data: { downloadUrl: `https://storage.test/${disposition}` } }));
		renderView(PROFILE);

		fireEvent.click(screen.getByRole("button", { name: "View" }));

		expect((await screen.findByTestId("preview")).textContent).toBe("ssm.pdf https://storage.test/inline https://storage.test/attachment");
		fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
		expect(screen.queryByTestId("preview")).toBeNull();
	});

	it("downloads a document and opens its source", async () => {
		mocks.downloadDocument.mockImplementation(({ disposition }) => Promise.resolve({ data: { downloadUrl: `https://storage.test/${disposition}` } }));
		renderView(PROFILE);

		fireEvent.click(screen.getByRole("button", { name: "Download" }));
		fireEvent.click(screen.getByRole("button", { name: "View source" }));

		await waitFor((): void => {
			expect(mocks.triggerBrowserDownload).toHaveBeenCalledWith("https://storage.test/attachment", "ssm.pdf");
			expect(mocks.openExternalDocument).toHaveBeenCalledWith("https://storage.test/inline");
		});
	});

	it.each(["View", "Download", "View source"])("says a document is not available when %s gets no link", async (action: string) => {
		mocks.downloadDocument.mockResolvedValue({ data: { downloadUrl: null } });
		renderView(PROFILE);

		fireEvent.click(screen.getByRole("button", { name: action }));

		expect(await screen.findByText("This document is still scanning or was rejected.")).toBeTruthy();
	});

	it.each(["View", "Download", "View source"])("shows why %s failed", async (action: string) => {
		mocks.downloadDocument.mockRejectedValue(new Error("Forbidden"));
		renderView(PROFILE);

		fireEvent.click(screen.getByRole("button", { name: action }));

		await waitFor((): void => {
			expect(screen.getByRole("alert").textContent).not.toBe("");
		});
	});
});

describe("MerchantKybVerificationView — read-only", () => {
	it("shows an approved verification read-only, even to a member who may edit", () => {
		renderView({ ...PROFILE, kybStatus: "APPROVED" });

		expect(screen.getByText(/Your business verification is approved/u)).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
	});
});
