// @vitest-environment jsdom
// An item's files on their own: each downloadable, sized and credited (and marked when posted with a comment);
// with UPDATE, a file attached from the picker (or refused, with the reason) and a file removed once confirmed.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { KanbanAttachmentSchema, type KanbanAttachment } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAROL, KANBAN_FIXTURE_NOW, STORY_ID } from "@/testing/kanban-test-fixtures";

import { KanbanAttachmentRejectedError } from "../../lib/use-attach-kanban-file";
import { KanbanTaskAttachments } from "../kanban-task-attachments";

interface AttachCallbacks {
	readonly onSuccess: (attachment: KanbanAttachment) => void;
	readonly onError: (error: Error) => void;
}

interface RemoveOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

const { attached, removed, download, toastSuccess, toastError } = vi.hoisted(() => ({
	attached: vi.fn<(input: { readonly taskId: string; readonly file: File }) => void>(),
	removed: vi.fn<(input: { readonly taskId: string; readonly attachmentId: string }) => void>(),
	download: vi.fn<() => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));

/** How the next attach and remove end: done, or refused with this error. */
let attachOutcome: "done" | Error = "done";
let removeOutcome: "done" | Error = "done";
let isAttaching = false;

const DOCUMENT = KanbanAttachmentSchema.parse({
	id: "0199d0c0-0000-7000-8000-0000000008a1",
	fileId: "0199d0c0-0000-7000-8000-0000000008b1",
	commentId: null,
	kind: "DOCUMENT",
	fileName: "plan.pdf",
	mimeType: "application/pdf",
	sizeBytes: 2048,
	uploadedBy: CAROL,
	createdAt: KANBAN_FIXTURE_NOW,
});
const IMAGE = KanbanAttachmentSchema.parse({
	...DOCUMENT,
	id: "0199d0c0-0000-7000-8000-0000000008a2",
	fileId: "0199d0c0-0000-7000-8000-0000000008b2",
	commentId: "0199d0c0-0000-7000-8000-0000000008c2",
	kind: "ATTACHMENT",
	fileName: "mock.png",
	mimeType: "image/png",
	sizeBytes: 3 * 1024 * 1024,
});

function attachMutate(input: { readonly taskId: string; readonly file: File }, callbacks: AttachCallbacks): void {
	attached(input);
	if (attachOutcome === "done") {
		callbacks.onSuccess(DOCUMENT);
	} else {
		callbacks.onError(attachOutcome);
	}
}

function removeMutation(options: RemoveOptions): object {
	return {
		mutateAsync: async (input: { readonly taskId: string; readonly attachmentId: string }): Promise<void> => {
			removed(input);
			if (removeOutcome === "done") {
				await options.onSuccess();
				return;
			}
			options.onError(removeOutcome);
			throw removeOutcome;
		},
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { kanban: { removeAttachment: { useMutation: removeMutation } } } }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("../../lib/use-kanban-attachment-download", () => ({ useKanbanAttachmentDownload: (): object => ({ isDownloading: false, download }) }));
vi.mock("../../lib/use-attach-kanban-file", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../lib/use-attach-kanban-file")>()),
	useAttachKanbanFile: (): object => ({ mutate: attachMutate, isPending: isAttaching }),
}));

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	const [queryClient] = React.useState((): QueryClient => new QueryClient());
	return (
		<QueryClientProvider client={queryClient}>
			<ClientTestProviders>{children}</ClientTestProviders>
		</QueryClientProvider>
	);
}

function renderFiles(attachments: readonly KanbanAttachment[], canEdit = true): void {
	render(<KanbanTaskAttachments taskId={STORY_ID} attachments={attachments} canEdit={canEdit} />, { wrapper: Providers });
}

function pick(files: readonly File[]): void {
	fireEvent.change(screen.getByLabelText("File to attach"), { target: { files } });
}

async function confirmRemoval(fileName: string): Promise<void> {
	fireEvent.click(screen.getByRole("button", { name: `Remove ${fileName}` }));
	const dialog = await screen.findByRole("alertdialog");
	await act(async (): Promise<void> => {
		fireEvent.click(within(dialog).getByRole("button", { name: /Delete|Remove/u }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	attachOutcome = "done";
	removeOutcome = "done";
	isAttaching = false;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("KanbanTaskAttachments", () => {
	it("lists the files sized and credited, each downloadable, and marks one posted with a comment", () => {
		renderFiles([DOCUMENT, IMAGE], false);

		expect(screen.getByText(/^2 KB, added by Carol White on /u)).toBeTruthy();
		expect(screen.getByText(/^3\.0 MB, added by Carol White on .*, with a comment$/u)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Download plan.pdf" }));
		expect(download).toHaveBeenCalledOnce();
		expect(screen.queryByRole("button", { name: "Remove plan.pdf" })).toBeNull();
		expect(screen.queryByRole("button", { name: /Attach file/u })).toBeNull();
	});

	it("says there are no files yet", () => {
		renderFiles([]);

		expect(screen.getByText("No files yet. PDFs count as documents, images as attachments.")).toBeTruthy();
	});

	it("attaches a picked file, and ignores a picker closed without one", () => {
		renderFiles([]);

		fireEvent.click(screen.getByRole("button", { name: /Attach file/u }));
		pick([]);
		expect(attached).not.toHaveBeenCalled();

		const file = new File(["%PDF-1.7"], "plan.pdf", { type: "application/pdf" });
		pick([file]);
		expect(attached).toHaveBeenCalledWith({ taskId: STORY_ID, file });
		expect(toastSuccess).toHaveBeenCalledWith({ title: "File attached", description: "plan.pdf" });
	});

	it("says why a file was refused: by the board's rules, or by the API", () => {
		renderFiles([]);

		attachOutcome = new KanbanAttachmentRejectedError("Attach a PDF or a JPEG, PNG or WebP image.");
		pick([new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })]);
		expect(toastError).toHaveBeenLastCalledWith({ title: "Could not attach the file", description: "Attach a PDF or a JPEG, PNG or WebP image." });

		attachOutcome = new ApiError({ message: "full", error: "KANBAN_ATTACHMENT_LIMIT_REACHED", statusCode: 409 });
		pick([new File(["%PDF-1.7"], "plan.pdf", { type: "application/pdf" })]);
		expect(toastError).toHaveBeenLastCalledWith(
			expect.objectContaining({ title: "Could not attach the file", description: "This task already holds the most attachments it can." }),
		);
	});

	it("says it is attaching while a file uploads", () => {
		isAttaching = true;
		renderFiles([]);

		expect(screen.getByRole("button", { name: /Attaching…/u })).toHaveProperty("disabled", true);
	});

	it("removes a file once confirmed, and says when the removal was refused", async () => {
		renderFiles([DOCUMENT, IMAGE]);
		await confirmRemoval("plan.pdf");
		expect(removed).toHaveBeenCalledWith({ taskId: STORY_ID, attachmentId: DOCUMENT.id });
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Attachment removed" });
		});

		removeOutcome = new ApiError({ message: "down", error: "SERVICE_UNAVAILABLE", statusCode: 503 });
		await confirmRemoval("mock.png");
		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not remove the attachment" }));
	});
});
