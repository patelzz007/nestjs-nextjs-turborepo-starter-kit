// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ExportRulesButton } from "@/contexts/releases/components/export-rules-button";

const { fetchOrThrow } = vi.hoisted(() => ({ fetchOrThrow: vi.fn<(query: object) => Promise<object>>() }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { featureFlags: { promotionExport: { fetchOrThrow } } } }),
}));

/** The download links the button made, as the browser would follow them. */
const downloads: string[] = [];

function recordDownload(this: HTMLAnchorElement): void {
	downloads.push(this.download);
}

async function pressExport(): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Export for another environment" }));
		await Promise.resolve();
		await Promise.resolve();
	});
}

const revokeObjectURL = vi.fn<(url: string) => void>();

beforeEach((): void => {
	downloads.length = 0;
	URL.createObjectURL = vi.fn((): string => "blob:export");
	URL.revokeObjectURL = revokeObjectURL;
	vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(recordDownload);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("ExportRulesButton", () => {
	it("saves the live rules as a file named after the flag, the environment and the revision", async () => {
		fetchOrThrow.mockResolvedValue({ data: { environment: "staging", revision: 7 } });
		render(<ExportRulesButton query={{ kind: "FLAG", key: "customer-tiers" }} />, { wrapper: UiKitTestProviders });

		await pressExport();

		expect(fetchOrThrow).toHaveBeenCalledWith({ kind: "FLAG", key: "customer-tiers" });
		expect(downloads).toEqual(["customer-tiers.staging.r7.json"]);
		expect(revokeObjectURL).toHaveBeenCalledWith("blob:export");
		expect(screen.getByRole("button", { name: "Export for another environment" }).hasAttribute("disabled")).toBe(false);
	});

	it("says why the export failed, and lets it be tried again", async () => {
		const failed = vi.spyOn(toastMessage, "error");
		fetchOrThrow.mockRejectedValue(new ApiError({ message: "Nothing live to export", error: "NOT_FOUND", statusCode: 404 }));
		render(<ExportRulesButton query={{ kind: "CONFIG", key: "reward-claim-cta" }} />, { wrapper: UiKitTestProviders });

		await pressExport();

		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not export the rules" }));
		expect(downloads).toEqual([]);
		expect(screen.getByRole("button", { name: "Export for another environment" }).hasAttribute("disabled")).toBe(false);
	});
});
