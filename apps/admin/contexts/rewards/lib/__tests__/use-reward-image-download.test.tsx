// @vitest-environment jsdom
// A reward's images at full size: one per click (a fresh link), or all of them as one ZIP; any failure is toasted.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { UNKNOWN_MUTATION_ERROR_MESSAGE } from "@/lib/api/mutation-error";

import { useRewardImageDownload } from "../use-reward-image-download";

type FetchImage = (input: { readonly rewardId: string; readonly fileId: string }) => Promise<{ readonly data: { readonly downloadUrl: string; readonly fileName: string } }>;
type DownloadArchive = (endpoint: object, input: { readonly rewardId: string }) => Promise<object>;

const mocks = vi.hoisted(
	(): {
		readonly fetchOrThrow: Mock<FetchImage>;
		readonly download: Mock<DownloadArchive>;
		readonly triggerBrowserDownload: Mock<(url: string, name: string) => void>;
		readonly saveDownloadedFile: Mock<(file: object) => void>;
		readonly toastMutationError: Mock<(title: string, error: Error) => void>;
	} => ({
		fetchOrThrow: vi.fn<FetchImage>(),
		download: vi.fn<DownloadArchive>(),
		triggerBrowserDownload: vi.fn<(url: string, name: string) => void>(),
		saveDownloadedFile: vi.fn<(file: object) => void>(),
		toastMutationError: vi.fn<(title: string, error: Error) => void>(),
	}),
);

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { rewardsAdmin: { downloadRewardImage: { fetchOrThrow: mocks.fetchOrThrow } }, download: mocks.download } }),
}));
vi.mock("@workspace/client/lib/storage/browser-download", () => ({ triggerBrowserDownload: mocks.triggerBrowserDownload }));
vi.mock("@workspace/client/lib/api/download", () => ({ apiDownloads: { rewardsAdmin: { rewardImagesArchive: {} } }, saveDownloadedFile: mocks.saveDownloadedFile }));
vi.mock("@/lib/api/mutation-error", () => ({ toastMutationError: mocks.toastMutationError, UNKNOWN_MUTATION_ERROR_MESSAGE: "Something went wrong." }));

afterEach((): void => {
	vi.clearAllMocks();
});

describe("useRewardImageDownload", () => {
	it("saves one image under its name, marking which one is on its way", async () => {
		mocks.fetchOrThrow.mockResolvedValue({ data: { downloadUrl: "https://files.test/a.jpg", fileName: "a.jpg" } });
		const { result } = renderHook(() => useRewardImageDownload());

		act((): void => {
			result.current.download("reward-1", "file-1");
		});
		expect(result.current.pendingFileId).toBe("file-1");

		await waitFor((): void => {
			expect(result.current.pendingFileId).toBeNull();
		});
		expect(mocks.triggerBrowserDownload).toHaveBeenCalledWith("https://files.test/a.jpg", "a.jpg");
	});

	it("saves every image as one archive", async () => {
		const archive = { fileName: "reward-photos.zip" };
		mocks.download.mockResolvedValue(archive);
		const { result } = renderHook(() => useRewardImageDownload());

		act((): void => {
			result.current.downloadAll("reward-1");
		});
		expect(result.current.isArchivePending).toBe(true);

		await waitFor((): void => {
			expect(result.current.isArchivePending).toBe(false);
		});
		expect(mocks.saveDownloadedFile).toHaveBeenCalledWith(archive);
	});

	it("toasts why a download failed, naming a non-Error failure plainly", async () => {
		const refused = new Error("Forbidden");
		mocks.fetchOrThrow.mockRejectedValue(refused);
		mocks.download.mockRejectedValue("offline");
		const { result } = renderHook(() => useRewardImageDownload());

		act((): void => {
			result.current.download("reward-1", "file-1");
			result.current.downloadAll("reward-1");
		});

		await waitFor((): void => {
			expect(mocks.toastMutationError.mock.calls).toEqual([
				["Download failed", refused],
				["Download failed", new Error(UNKNOWN_MUTATION_ERROR_MESSAGE)],
			]);
		});
	});

	it("names an image download that failed with a non-Error plainly", async () => {
		mocks.fetchOrThrow.mockRejectedValue("offline");
		const { result } = renderHook(() => useRewardImageDownload());

		act((): void => {
			result.current.download("reward-1", "file-1");
		});

		await waitFor((): void => {
			expect(mocks.toastMutationError).toHaveBeenCalledWith("Download failed", new Error(UNKNOWN_MUTATION_ERROR_MESSAGE));
		});
	});
});
