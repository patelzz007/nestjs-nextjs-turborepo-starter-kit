// @vitest-environment jsdom
// One attachment download: a fresh link per click, saved by the browser; a refused link becomes a toast.
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { useKanbanAttachmentDownload } from "../use-kanban-attachment-download";

type FetchDownload = (input: {
	readonly taskId: string;
	readonly attachmentId: string;
}) => Promise<{ readonly data: { readonly downloadUrl: string; readonly fileName: string } }>;

const mocks = vi.hoisted(
	(): {
		readonly fetchOrThrow: Mock<FetchDownload>;
		readonly triggerBrowserDownload: Mock<(url: string, name: string) => void>;
		readonly toastMutationError: Mock<(title: string, error: Error) => void>;
	} => ({
		fetchOrThrow: vi.fn<FetchDownload>(),
		triggerBrowserDownload: vi.fn<(url: string, name: string) => void>(),
		toastMutationError: vi.fn<(title: string, error: Error) => void>(),
	}),
);

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { kanban: { attachmentDownload: { fetchOrThrow: mocks.fetchOrThrow } } } }),
}));
vi.mock("@workspace/client/lib/storage/browser-download", () => ({ triggerBrowserDownload: mocks.triggerBrowserDownload }));
vi.mock("@/lib/api/mutation-error", () => ({ toastMutationError: mocks.toastMutationError }));

afterEach((): void => {
	vi.clearAllMocks();
});

describe("useKanbanAttachmentDownload", () => {
	it("asks for a fresh link and hands it to the browser, busy until it is done", async () => {
		mocks.fetchOrThrow.mockResolvedValue({ data: { downloadUrl: "https://files.test/spec.pdf", fileName: "spec.pdf" } });
		const { result } = renderHook(() => useKanbanAttachmentDownload("task-1", "file-1"));

		act((): void => {
			result.current.download();
		});
		expect(result.current.isDownloading).toBe(true);

		await waitFor((): void => {
			expect(result.current.isDownloading).toBe(false);
		});
		expect(mocks.fetchOrThrow).toHaveBeenCalledWith({ taskId: "task-1", attachmentId: "file-1" });
		expect(mocks.triggerBrowserDownload).toHaveBeenCalledWith("https://files.test/spec.pdf", "spec.pdf");
	});

	it("says why a link was refused", async () => {
		const refused = new Error("Forbidden");
		mocks.fetchOrThrow.mockRejectedValue(refused);
		const { result } = renderHook(() => useKanbanAttachmentDownload("task-1", "file-1"));

		act((): void => {
			result.current.download();
		});

		await waitFor((): void => {
			expect(mocks.toastMutationError).toHaveBeenCalledWith("Could not download the file", refused);
		});
		expect(result.current.isDownloading).toBe(false);
	});

	it("names a failure that is not an Error plainly", async () => {
		const reject = Promise.reject.bind(Promise);
		mocks.fetchOrThrow.mockImplementation(() => reject("network gone"));
		const { result } = renderHook(() => useKanbanAttachmentDownload("task-1", "file-1"));

		act((): void => {
			result.current.download();
		});

		await waitFor((): void => {
			expect(mocks.toastMutationError).toHaveBeenCalledWith("Could not download the file", new Error("Download failed"));
		});
	});
});
