// @vitest-environment jsdom
// An item's discussion on its own: pages of comments (each with its files and a copy-link menu), the empty, failed
// and loading list, and — with UPDATE — the box that posts text, files or both, refusing files the board does not
// take and saying why a post failed.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { ApiPaginatedMetaSchema, KANBAN_COMMENT_FILE_LIMIT, KanbanCommentSchema, type ApiPaginatedMeta, type KanbanComment } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { CAROL, DAN, KANBAN_FIXTURE_NOW, STORY_ID } from "@/testing/kanban-test-fixtures";

import { KanbanAttachmentRejectedError } from "../../lib/use-attach-kanban-file";
import { KanbanTaskComments } from "../kanban-task-comments";

interface CommentsAnswer {
	readonly data: { readonly data: readonly KanbanComment[]; readonly meta: ApiPaginatedMeta } | undefined;
	readonly isError: boolean;
	readonly isLoading: boolean;
	readonly isFetching: boolean;
}

/** How the next post ends: posted, or refused with this error. */
type PostOutcome = "posted" | Error;

interface PostCallbacks {
	readonly onSuccess: () => void;
	readonly onError: (error: Error) => void;
}

interface PostInput {
	readonly taskId: string;
	readonly body: string;
	readonly files: readonly File[];
	readonly idempotencyKey: string;
}

const { toastSuccess, toastError, download, commentsQuery, post } = vi.hoisted(() => ({
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	download: vi.fn<() => void>(),
	commentsQuery: vi.fn<(input: { readonly taskId: string; readonly page: number; readonly limit: number }) => void>(),
	post: vi.fn<(input: PostInput) => void>(),
}));

let answer: CommentsAnswer;
let outcome: PostOutcome = "posted";
let isPosting = false;

function commentsAnswer(input: { readonly taskId: string; readonly page: number; readonly limit: number }): CommentsAnswer {
	commentsQuery(input);
	return answer;
}

function mutate(input: PostInput, callbacks: PostCallbacks): void {
	post(input);
	if (outcome === "posted") {
		callbacks.onSuccess();
	} else {
		callbacks.onError(outcome);
	}
}

/** Whether the session knows its user yet (it does not for a moment while it refreshes). */
const session = vi.hoisted((): { userKnown: boolean } => ({ userKnown: true }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { kanban: { comments: { useQuery: commentsAnswer } } }, user: session.userKnown ? { id: CAROL.id, fullName: CAROL.name } : null }),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("../../lib/use-kanban-attachment-download", () => ({ useKanbanAttachmentDownload: (): object => ({ isDownloading: false, download }) }));
vi.mock("../../lib/use-attach-kanban-file", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../lib/use-attach-kanban-file")>()),
	useCommentWithFiles: (): object => ({ mutate, isPending: isPosting }),
}));

function meta(total: number, page: number, totalPages: number): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "fixture",
		timestamp: KANBAN_FIXTURE_NOW,
		limit: 20,
		total,
		page,
		totalPages,
		nextCursor: null,
		hasNext: page < totalPages,
		hasPrevious: page > 1,
	});
}

const WITH_FILES = KanbanCommentSchema.parse({
	id: "0199d0c0-0000-7000-8000-0000000003a1",
	taskId: STORY_ID,
	body: "Spec and mock attached.",
	author: DAN,
	attachments: [
		{
			id: "0199d0c0-0000-7000-8000-0000000003b1",
			fileId: "0199d0c0-0000-7000-8000-0000000003c1",
			commentId: "0199d0c0-0000-7000-8000-0000000003a1",
			kind: "DOCUMENT",
			fileName: "spec.pdf",
			mimeType: "application/pdf",
			sizeBytes: 2048,
			uploadedBy: DAN,
			createdAt: KANBAN_FIXTURE_NOW,
		},
		{
			id: "0199d0c0-0000-7000-8000-0000000003b2",
			fileId: "0199d0c0-0000-7000-8000-0000000003c2",
			commentId: "0199d0c0-0000-7000-8000-0000000003a1",
			kind: "ATTACHMENT",
			fileName: "mock.png",
			mimeType: "image/png",
			sizeBytes: 4096,
			uploadedBy: DAN,
			createdAt: KANBAN_FIXTURE_NOW,
		},
	],
	createdAt: KANBAN_FIXTURE_NOW,
});
const FILES_ONLY = KanbanCommentSchema.parse({
	id: "0199d0c0-0000-7000-8000-0000000003a2",
	taskId: STORY_ID,
	body: "",
	author: CAROL,
	attachments: [],
	createdAt: KANBAN_FIXTURE_NOW,
});

function pdf(name: string): File {
	return new File(["%PDF-1.7"], name, { type: "application/pdf" });
}

/** The app's providers, with a query client of the test's own (a post refreshes the item's and the boards' queries). */
function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	const [queryClient] = React.useState((): QueryClient => new QueryClient());
	return (
		<QueryClientProvider client={queryClient}>
			<ClientTestProviders>{children}</ClientTestProviders>
		</QueryClientProvider>
	);
}

function renderComments(canComment = true): void {
	render(<KanbanTaskComments taskId={STORY_ID} canComment={canComment} />, { wrapper: Providers });
}

function pickFiles(files: readonly File[]): void {
	fireEvent.change(screen.getByLabelText("Files for the comment"), { target: { files } });
}

describe("KanbanTaskComments", () => {
	installJsdomUiShims();

	beforeEach((): void => {
		session.userKnown = true;
		answer = { data: { data: [WITH_FILES, FILES_ONLY], meta: meta(2, 1, 1) }, isError: false, isLoading: false, isFetching: false };
		outcome = "posted";
		isPosting = false;
	});

	afterEach((): void => {
		cleanup();
		vi.clearAllMocks();
	});

	it("lists the comments with their files, each downloadable", () => {
		renderComments(false);

		expect(screen.queryByRole("textbox", { name: "Comment" })).toBeNull();
		const first = screen.getByRole("article", { name: `Comment by ${DAN.name}` });
		expect(within(first).getByText("Spec and mock attached.")).toBeTruthy();
		fireEvent.click(within(first).getByRole("button", { name: "Download spec.pdf" }));
		fireEvent.click(within(first).getByRole("button", { name: "Download mock.png" }));
		expect(download).toHaveBeenCalledTimes(2);
		// A comment of files only has no text paragraph and no file list of its own here.
		expect(within(screen.getByRole("article", { name: `Comment by ${CAROL.name}` })).queryByRole("list")).toBeNull();
	});

	it("copies a link to a comment, and says when the clipboard refuses", async () => {
		renderComments(false);

		fireEvent.click(screen.getByRole("button", { name: `Actions for the comment by ${DAN.name}` }));
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("menuitem", { name: "Copy link" }));
			await Promise.resolve();
		});
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Link copied" });

		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (): Promise<void> => Promise.reject(new Error("denied")) } });
		fireEvent.click(screen.getByRole("button", { name: `Actions for the comment by ${CAROL.name}` }));
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("menuitem", { name: "Copy link" }));
			await Promise.resolve();
		});
		expect(toastError).toHaveBeenCalledWith({ title: "Could not copy the link" });
	});

	it("says when there are no comments, when they could not load, and nothing while they load", () => {
		answer = { data: { data: [], meta: meta(0, 1, 1) }, isError: false, isLoading: false, isFetching: false };
		renderComments(false);
		expect(screen.getByText("No comments yet.")).toBeTruthy();
		cleanup();

		answer = { data: undefined, isError: true, isLoading: false, isFetching: false };
		renderComments(false);
		expect(screen.getByText("Could not load the comments.")).toBeTruthy();
		cleanup();

		answer = { data: undefined, isError: false, isLoading: true, isFetching: true };
		renderComments(false);
		expect(screen.queryByText("No comments yet.")).toBeNull();
	});

	it("pages through the comments", () => {
		// The middle of three pages, so both directions are open.
		answer = { data: { data: [WITH_FILES], meta: meta(41, 2, 3) }, isError: false, isLoading: false, isFetching: false };
		renderComments(false);

		fireEvent.click(screen.getByRole("button", { name: /next/iu }));
		expect(commentsQuery).toHaveBeenLastCalledWith({ taskId: STORY_ID, page: 2, limit: 20 });
		fireEvent.click(screen.getByRole("button", { name: /previous/iu }));
		expect(commentsQuery).toHaveBeenLastCalledWith({ taskId: STORY_ID, page: 1, limit: 20 });
	});

	it("posts a comment with text and files, then clears the box", () => {
		renderComments();
		const box = screen.getByRole("textbox", { name: "Comment" });
		const send = screen.getByRole("button", { name: "Comment" });
		expect(send).toHaveProperty("disabled", true);

		fireEvent.click(screen.getByRole("button", { name: "Attach files" }));
		pickFiles([pdf("brief.pdf"), pdf("notes.pdf")]);
		fireEvent.click(screen.getByRole("button", { name: "Remove notes.pdf" }));
		fireEvent.change(box, { target: { value: "Looks good" } });
		fireEvent.click(send);

		expect(post).toHaveBeenCalledWith(expect.objectContaining({ taskId: STORY_ID, body: "Looks good" }));
		expect(post.mock.lastCall?.at(0)?.files.map((file: File): string => file.name)).toEqual(["brief.pdf"]);
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Comment added" });
		expect(box).toHaveProperty("value", "");
		expect(screen.queryByRole("list", { name: "Files to post" })).toBeNull();
	});

	it("posts nothing while the box is empty", () => {
		renderComments();
		const form = screen.getByRole("textbox", { name: "Comment" }).closest("form");
		if (form === null) {
			throw new Error("the comment box is not a form");
		}

		fireEvent.change(screen.getByRole("textbox", { name: "Comment" }), { target: { value: "   " } });
		fireEvent.submit(form);

		expect(post).not.toHaveBeenCalled();
	});

	it("draws the comment box with a blank avatar while the session's user is not known yet", () => {
		session.userKnown = false;
		renderComments();

		expect(screen.getByRole("textbox", { name: "Comment" })).toBeTruthy();
		const avatar = screen.getByRole("textbox", { name: "Comment" }).closest("form")?.querySelector('[data-slot="avatar-fallback"]');
		expect(avatar?.textContent).toBe("");
	});

	it("ignores a file pick that carries no file list", () => {
		renderComments();

		fireEvent.change(screen.getByLabelText("Files for the comment"), { target: { files: null } });

		expect(toastError).not.toHaveBeenCalled();
		expect(screen.queryByRole("list", { name: "Files to post" })).toBeNull();
	});

	it("refuses a file the board does not take, and more files than a comment carries", () => {
		renderComments();

		pickFiles([new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" })]);
		expect(toastError).toHaveBeenLastCalledWith({ title: "Could not add the file", description: "Attach a PDF or a JPEG, PNG or WebP image." });

		pickFiles(Array.from({ length: KANBAN_COMMENT_FILE_LIMIT + 1 }, (_: undefined, index: number): File => pdf(`file-${String(index)}.pdf`)));
		expect(toastError).toHaveBeenLastCalledWith({ title: "Too many files", description: `A comment carries at most ${String(KANBAN_COMMENT_FILE_LIMIT)} files.` });
		expect(screen.queryByRole("list", { name: "Files to post" })).toBeNull();
	});

	it("says why a post failed: a refused file, or the API's reason", () => {
		renderComments();
		const box = screen.getByRole("textbox", { name: "Comment" });

		outcome = new KanbanAttachmentRejectedError("Attach a file of at most 10 MB.");
		fireEvent.change(box, { target: { value: "With a big file" } });
		fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		expect(toastError).toHaveBeenLastCalledWith({ title: "Could not add the comment", description: "Attach a file of at most 10 MB." });

		outcome = new ApiError({ message: "gone", error: "KANBAN_TASK_NOT_FOUND", statusCode: 404 });
		fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		expect(toastError).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Could not add the comment", description: "This item was deleted." }));
		// A failed post keeps what was written.
		expect(box).toHaveProperty("value", "With a big file");
	});

	it("says it is posting (or uploading) while a post is on its way", () => {
		isPosting = true;
		renderComments();

		expect(screen.getByRole("button", { name: "Posting…" })).toHaveProperty("disabled", true);
		expect(screen.getByRole("button", { name: "Attach files" })).toHaveProperty("disabled", true);

		// With files picked, the post is an upload.
		pickFiles([pdf("brief.pdf")]);
		expect(screen.getByRole("button", { name: "Uploading…" })).toHaveProperty("disabled", true);
	});
});
