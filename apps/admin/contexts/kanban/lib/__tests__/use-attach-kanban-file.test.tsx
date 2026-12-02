// @vitest-environment jsdom
// Attaching files to a board item: refused before upload when signed out or too large; otherwise uploaded,
// scanned, then attached (or posted with a comment, under the draft's idempotency key).
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { IDEMPOTENCY_KEY_HEADER } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { assertAttachmentAllowed, KANBAN_ATTACHMENT_FILE_POLICY, KanbanAttachmentRejectedError, useAttachKanbanFile, useCommentWithFiles } from "../use-attach-kanban-file";

type Mutate = (input: object, options?: object) => Promise<{ readonly data: object }>;

const mocks = vi.hoisted(
	(): {
		readonly user: { current: { readonly id: string } | null };
		readonly attachFile: Mock<Mutate>;
		readonly addComment: Mock<Mutate>;
		readonly uploadFileDirect: Mock<(api: object, input: object, file: File) => Promise<{ readonly fileId: string }>>;
		readonly waitForFileReady: Mock<(api: object, fileId: string) => Promise<{ readonly file: { readonly id: string } }>>;
	} => ({
		user: { current: { id: "user-1" } },
		attachFile: vi.fn<Mutate>(),
		addComment: vi.fn<Mutate>(),
		uploadFileDirect: vi.fn<(api: object, input: object, file: File) => Promise<{ readonly fileId: string }>>(),
		waitForFileReady: vi.fn<(api: object, fileId: string) => Promise<{ readonly file: { readonly id: string } }>>(),
	}),
);

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ user: mocks.user.current, api: { kanban: { attachFile: { mutate: mocks.attachFile }, addComment: { mutate: mocks.addComment } } } }),
}));
vi.mock("@workspace/client/lib/storage/direct-upload", () => ({
	uploadFileDirect: mocks.uploadFileDirect,
	waitForFileReady: mocks.waitForFileReady,
	toDocumentMimeType: (file: File): string => file.type,
}));

const PDF = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });

function wrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>;
}

afterEach((): void => {
	vi.clearAllMocks();
	mocks.user.current = { id: "user-1" };
});

describe("assertAttachmentAllowed", () => {
	it("refuses a file larger than the board allows", () => {
		const huge = new File(["x"], "big.pdf", { type: "application/pdf" });
		Object.defineProperty(huge, "size", { value: KANBAN_ATTACHMENT_FILE_POLICY.maxBytes + 1 });

		expect((): void => {
			assertAttachmentAllowed(huge);
		}).toThrow(/Attach a file of at most \d+ MB\./u);
	});

	it("refuses a type the board does not take", () => {
		expect((): void => {
			assertAttachmentAllowed(new File(["x"], "notes.txt", { type: "text/plain" }));
		}).toThrow(KanbanAttachmentRejectedError);
	});
});

describe("useAttachKanbanFile", () => {
	it("uploads the file, waits for its scan, then attaches it to the item", async () => {
		mocks.uploadFileDirect.mockResolvedValue({ fileId: "upload-1" });
		mocks.waitForFileReady.mockResolvedValue({ file: { id: "file-1" } });
		mocks.attachFile.mockResolvedValue({ data: { id: "attachment-1" } });
		const { result } = renderHook(() => useAttachKanbanFile(), { wrapper });

		await expect(result.current.mutateAsync({ taskId: "task-1", file: PDF })).resolves.toEqual({ id: "attachment-1" });
		expect(mocks.uploadFileDirect).toHaveBeenCalledWith(
			expect.anything(),
			{ category: "KANBAN_TASK_ATTACHMENT", userId: "user-1", fileName: "spec.pdf", mimeType: "application/pdf" },
			PDF,
		);
		expect(mocks.attachFile).toHaveBeenCalledWith({ taskId: "task-1", fileId: "file-1" });
	});

	it("asks to sign in again before uploading anything when the session is gone", async () => {
		mocks.user.current = null;
		const { result } = renderHook(() => useAttachKanbanFile(), { wrapper });

		await expect(result.current.mutateAsync({ taskId: "task-1", file: PDF })).rejects.toThrow("Sign in again to attach files.");
		expect(mocks.uploadFileDirect).not.toHaveBeenCalled();
	});
});

describe("useCommentWithFiles", () => {
	it("uploads each file in turn, then posts the comment with their ids under the draft's key", async () => {
		mocks.uploadFileDirect.mockResolvedValueOnce({ fileId: "upload-1" }).mockResolvedValueOnce({ fileId: "upload-2" });
		mocks.waitForFileReady.mockResolvedValueOnce({ file: { id: "file-1" } }).mockResolvedValueOnce({ file: { id: "file-2" } });
		mocks.addComment.mockResolvedValue({ data: { id: "comment-1" } });
		const { result } = renderHook(() => useCommentWithFiles(), { wrapper });

		await expect(result.current.mutateAsync({ taskId: "task-1", body: "See attached", files: [PDF, PDF], idempotencyKey: "draft-1" })).resolves.toEqual({ id: "comment-1" });
		await waitFor((): void => {
			expect(mocks.addComment).toHaveBeenCalledWith(
				{ taskId: "task-1", body: "See attached", fileIds: ["file-1", "file-2"] },
				{ headers: { [IDEMPOTENCY_KEY_HEADER]: "draft-1" } },
			);
		});
	});
});
