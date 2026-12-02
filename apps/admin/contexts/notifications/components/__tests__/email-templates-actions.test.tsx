// @vitest-environment jsdom
// The email templates page beyond selection (email-templates.test.tsx covers that): the loading and failed list,
// an empty catalogue, a template's preview still rendering, the three views of a preview and copying each, and the
// test send — every result the sender reports, a request that never arrives, and the pending state.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import {
	EmailPreviewListResponseSchema,
	EmailPreviewSchema,
	EmailSendResultSchema,
	epochMs,
	PERMISSION,
	type EmailPreview,
	type EmailPreviewListResponse,
	type EmailSendResult,
	type Envelope,
} from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import EmailPreviewView from "../email-templates";

interface ListAnswer {
	readonly data: { readonly data: EmailPreviewListResponse } | undefined;
	readonly isLoading: boolean;
	readonly error: Error | null;
}

const { toastSuccess, toastError, sendTest } = vi.hoisted(() => ({
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	sendTest: vi.fn<(input: { readonly key: string }) => Promise<{ readonly data: EmailSendResult }>>(),
}));

const LIST = EmailPreviewListResponseSchema.parse({
	templates: [
		{ key: "verification", label: "Verify email", description: "Account verification", sampleTo: "user@example.com", sampleSubject: "Verify your email" },
		{ key: "welcome", label: "Welcome", description: "Sent after sign-up", sampleTo: "user@example.com", sampleSubject: "Welcome aboard" },
	],
});
const VERIFICATION = EmailPreviewSchema.parse({
	key: "verification",
	label: "Verify email",
	description: "Account verification",
	subject: "Verify your email",
	to: "user@example.com",
	previewText: "Confirm your address",
	html: "<p>Hello</p>",
	text: "Hello in plain text",
	props: {},
});

let listAnswer: ListAnswer;
/** The preview the detail query holds, whatever key it is asked for (another key: still rendering). */
let detailHeld: EmailPreview | undefined;
let isSending = false;

function listQuery(): ListAnswer {
	return listAnswer;
}

function detailQuery(): { readonly data: { readonly data: EmailPreview } | undefined } {
	return { data: detailHeld === undefined ? undefined : { data: detailHeld } };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			email: {
				previewList: { useQuery: listQuery },
				previewDetail: { useQuery: detailQuery, usePrefetch: (): (() => void) => vi.fn() },
				previewSend: { useMutation: (): object => ({ mutateAsync: sendTest, isPending: isSending }) },
			},
		},
	}),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));

const LIST_ENVELOPE: Envelope<EmailPreviewListResponse> = { success: true, data: LIST, meta: { correlationId: "fixture", timestamp: epochMs(1_786_300_000_000) } };

function renderPage(initialDetail?: Envelope<EmailPreview>): void {
	render(
		<SessionAbilityProvider capabilities={[PERMISSION.EMAIL.READ, PERMISSION.EMAIL.CREATE]} namespace="platform">
			<EmailPreviewView initialList={LIST_ENVELOPE} initialDetail={initialDetail} />
		</SessionAbilityProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function writeClipboard(writeText: (text: string) => Promise<void>): void {
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

async function settle(): Promise<void> {
	await act(async (): Promise<void> => {
		await Promise.resolve();
	});
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/emails/templates");
	listAnswer = { data: { data: LIST }, isLoading: false, error: null };
	detailHeld = VERIFICATION;
	isSending = false;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	Reflect.deleteProperty(navigator, "clipboard");
});

describe("EmailPreviewView: the list", () => {
	it("sketches the page while the templates load, and says when they could not", () => {
		listAnswer = { data: undefined, isLoading: true, error: null };
		renderPage();
		expect(screen.queryByRole("heading", { name: "Email Templates" })).toBeNull();
		cleanup();

		listAnswer = { data: undefined, isLoading: false, error: new Error("down") };
		renderPage();
		expect(screen.getByText(/Failed to load email templates/u)).toBeTruthy();
	});

	it("asks for a template when the catalogue has none", () => {
		listAnswer = { data: { data: { templates: [] } }, isLoading: false, error: null };
		detailHeld = undefined;
		renderPage();

		expect(screen.getByText("Select a template to preview.")).toBeTruthy();
		expect(screen.getByText("0 templates")).toBeTruthy();
	});
});

describe("EmailPreviewView: the preview", () => {
	it("keeps the previous preview, dimmed, while the selected one renders", () => {
		window.history.replaceState(null, "", "/emails/templates?key=welcome");
		renderPage();

		expect(screen.getByText("Rendering…")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Copy" })).toHaveProperty("disabled", true);
		expect(screen.getByRole("button", { name: "Send test email" })).toHaveProperty("disabled", true);
	});

	it("sketches the preview until the first one arrives, using a server-rendered one for the same template", () => {
		detailHeld = undefined;
		renderPage({ success: true, data: { ...VERIFICATION, key: "welcome" }, meta: LIST_ENVELOPE.meta });
		expect(screen.queryByTitle("Verify email preview")).toBeNull();
		cleanup();

		detailHeld = VERIFICATION;
		renderPage({ success: true, data: VERIFICATION, meta: LIST_ENVELOPE.meta });
		expect(screen.getByTitle("Verify email preview")).toBeTruthy();
	});

	it("copies the HTML, or the plain text in the Text view, marking the copy for a moment", async () => {
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
		writeClipboard(writeText);
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "HTML" }));
		fireEvent.click(screen.getByRole("button", { name: "Copy" }));
		await settle();
		expect(writeText).toHaveBeenLastCalledWith("<p>Hello</p>");
		expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Text" }));
		fireEvent.click(screen.getByRole("button", { name: "Copied" }));
		await settle();
		expect(writeText).toHaveBeenLastCalledWith("Hello in plain text");
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Copied to clipboard" });
	});

	it("goes back from Copied to Copy after a moment", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		writeClipboard(vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined));
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Copy" }));
		await settle();
		expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
		act((): void => {
			vi.runOnlyPendingTimers();
		});
		vi.useRealTimers();

		expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
	});

	it("sketches the header while the selected template is not in the loaded list", () => {
		window.history.replaceState(null, "", "/emails/templates?key=password-changed");
		renderPage();

		expect(screen.getByText("Loading template details…")).toBeTruthy();
	});

	it("says when the browser refuses the clipboard", async () => {
		writeClipboard((): Promise<void> => Promise.reject(new Error("denied")));
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Copy" }));
		await settle();

		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not copy" }));
	});
});

describe("EmailPreviewView: the test send", () => {
	const RESULTS: readonly [string, EmailSendResult, "success" | "error", string][] = [
		["a send", EmailSendResultSchema.parse({ ok: true, id: "re_1", mode: "send" }), "success", "Sent! Resend id re_1"],
		["a queued send", EmailSendResultSchema.parse({ ok: true, id: "job_2", mode: "queued" }), "success", "Queued (queued) — id job_2"],
		["a refusal with a detail", EmailSendResultSchema.parse({ ok: false, reason: "config", detail: "No API key" }), "error", "Send failed: config — No API key"],
		["a refusal without one", EmailSendResultSchema.parse({ ok: false, reason: "timeout" }), "error", "Send failed: timeout"],
	];

	it.each(RESULTS)("reports %s", async (_case: string, result: EmailSendResult, outcome: "success" | "error", title: string): Promise<void> => {
		sendTest.mockResolvedValue({ data: result });
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Send test email" }));
		await settle();

		expect(sendTest).toHaveBeenCalledWith({ key: "verification" });
		expect(outcome === "success" ? toastSuccess : toastError).toHaveBeenCalledWith({ title });
	});

	it("says when the request never reached the API", async () => {
		sendTest.mockRejectedValue(new Error("offline"));
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Send test email" }));
		await settle();

		expect(toastError).toHaveBeenCalledWith({ title: "Send request failed — check that the API is running." });
	});

	it("says it is sending while a test send is on its way", () => {
		isSending = true;
		renderPage();

		expect(screen.getByRole("button", { name: "Sending…" })).toHaveProperty("disabled", true);
	});
});
