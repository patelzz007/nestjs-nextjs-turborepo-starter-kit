// @vitest-environment jsdom
// The hook around the poll (the poll itself is use-onboarding-document-status.test.ts's): nothing to watch without
// files, the verdict once the scan settles, and no update after the screen left.
import { renderHook, waitFor } from "@testing-library/react";
import { epochMs, type MerchantOnboardingDocumentStatusResponse } from "@workspace/shared";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { useOnboardingDocumentStatus } from "../use-onboarding-document-status";

type DocumentStatus = (input: { readonly token: string; readonly fileIds: string[] }) => Promise<{ readonly data: MerchantOnboardingDocumentStatusResponse }>;

const mocks = vi.hoisted((): { readonly documentStatus: Mock<DocumentStatus> } => ({ documentStatus: vi.fn<DocumentStatus>() }));

vi.mock("../../../identity/index", () => ({
	useAuth: (): object => ({ api: { tenants: { onboarding: { documentStatus: { mutate: mocks.documentStatus } } } } }),
}));

const FILE_ID = "4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e4f";

afterEach((): void => {
	vi.clearAllMocks();
});

describe("useOnboardingDocumentStatus", () => {
	it("asks nothing while there is no file to watch", () => {
		const { result } = renderHook(() => useOnboardingDocumentStatus("token", []));

		expect(result.current).toStrictEqual({ kind: "polling", documents: [] });
		expect(mocks.documentStatus).not.toHaveBeenCalled();
	});

	it("reports the verdict once no document is scanning", async () => {
		const documents = [
			{ id: FILE_ID, fileName: "ssm.pdf", mimeType: "application/pdf", sizeBytes: 2_048, scanStatus: "CLEAN", uploadedAt: epochMs(0) },
		] satisfies MerchantOnboardingDocumentStatusResponse["documents"];
		mocks.documentStatus.mockResolvedValue({ data: { documents } });

		const { result } = renderHook(() => useOnboardingDocumentStatus("token", [FILE_ID]));

		await waitFor((): void => {
			expect(result.current).toStrictEqual({ kind: "settled", documents });
		});
		expect(mocks.documentStatus).toHaveBeenCalledWith({ token: "token", fileIds: [FILE_ID] });
	});

	it("stops reporting once the screen left, even when the answer comes back failed", async () => {
		let fail: (error: Error) => void = (): void => undefined;
		mocks.documentStatus.mockReturnValue(
			new Promise((_resolve, reject): void => {
				fail = reject;
			}),
		);
		const { result, unmount } = renderHook(() => useOnboardingDocumentStatus("token", [FILE_ID]));

		unmount();
		fail(new Error("network down"));
		await Promise.resolve();

		expect(result.current).toStrictEqual({ kind: "polling", documents: [] });
	});
});
