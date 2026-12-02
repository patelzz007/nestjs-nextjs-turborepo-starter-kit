// @vitest-environment jsdom
// The email log beyond its URL state (email-log-table.test.tsx covers that): the status filter set and cleared in
// the URL; a send that failed showing its error, in its row and on its phone card; Refresh asking the API again;
// and the first page loading or failing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { ApiPaginatedMetaSchema, EmailLogEntrySchema, type EmailLogEntry } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TABLE_TEXT_DEBOUNCE_MS } from "@/lib/data-table/use-table-text-draft";
import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";

import EmailLogView from "../email-log-table";

interface FilterHandler {
	current: ((filterKey: string, value: string | null) => void) | undefined;
}

interface LogAnswer {
	readonly data: { readonly data: readonly EmailLogEntry[]; readonly meta: object } | undefined;
	readonly isLoading: boolean;
	readonly error: Error | null;
}

const { refetch } = vi.hoisted(() => ({ refetch: vi.fn<() => Promise<void>>() }));
const filterHandler: FilterHandler = { current: undefined };

const META = ApiPaginatedMetaSchema.parse({
	correlationId: "fixture",
	timestamp: 1_790_000_000_000,
	limit: 25,
	total: 2,
	page: 1,
	totalPages: 1,
	nextCursor: null,
	hasNext: false,
	hasPrevious: false,
});

let answer: LogAnswer;
/** Whether the log is fetching again in the background (a page is already shown). */
let refetching = false;

function logQuery(): object {
	return { ...answer, isFetching: refetching, refetch };
}

vi.mock("@/contexts/notifications/lib/email-log-live", () => ({ useEmailLogLive: (): string => "open" }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { email: { logList: { useQuery: logQuery } } } }) }));
vi.mock("@/lib/data-table/use-url-list-paging", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/data-table/use-url-list-paging")>();
	return {
		...actual,
		useUrlListPaging: <TData extends object, TField extends string>(
			options: UrlListPagingOptions<TData, TField>,
		): ReturnType<typeof actual.useUrlListPaging<TData, TField>> => {
			filterHandler.current = options.onFilterChange;
			return actual.useUrlListPaging(options);
		},
	};
});

function entry(fields: Partial<EmailLogEntry>): EmailLogEntry {
	return EmailLogEntrySchema.parse({
		id: "0193f2c4-0000-7000-8000-0000000ff001",
		subject: "Verify your email",
		to: "jane@example.com",
		templateKey: "verification",
		status: "sent",
		error: null,
		createdAt: 1_790_000_000_000,
		updatedAt: 1_790_000_000_000,
		...fields,
	});
}

const SENT = entry({});
const FAILED = entry({ id: "0193f2c4-0000-7000-8000-0000000ff002", subject: "Reset your password", status: "failed", error: "Mailbox does not exist" });

function renderLog(): void {
	render(<EmailLogView />, { wrapper: ClientTestProviders });
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/emails/log");
	answer = { data: { data: [SENT, FAILED], meta: META }, isLoading: false, error: null };
	refetching = false;
	refetch.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("EmailLogView", () => {
	it("filters by status in the URL, ignoring other columns, and clears it back to all", async () => {
		renderLog();
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		act((): void => {
			choose("status", "failed");
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("status"))).toBe("failed");

		act((): void => {
			choose("to", "jane@example.com");
		});
		await flushUrlUpdates();
		act((): void => {
			choose("status", null);
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("status"))).toBeNull();
	});

	it("searches by the typed text once typing pauses, back on the first page", async () => {
		vi.useFakeTimers();
		window.history.replaceState(null, "", "/emails/log?page=2");
		renderLog();

		fireEvent.change(screen.getByDisplayValue(""), { target: { value: "jane" } });
		act((): void => {
			vi.advanceTimersByTime(TABLE_TEXT_DEBOUNCE_MS);
		});
		await flushUrlUpdates();
		vi.useRealTimers();

		expect(window.location.search).toBe("?search=jane");
	});

	it("clears a search and the status filter that hide every send in one press", async () => {
		window.history.replaceState(null, "", `/emails/log?search=nobody&${listFilterKey("status")}=failed`);
		answer = { data: { data: [], meta: META }, isLoading: false, error: null };
		renderLog();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});

	it("keeps the rows shown, marked busy, while it fetches them again", () => {
		refetching = true;
		renderLog();

		expect(screen.getByText("Reset your password")).toBeTruthy();
		expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
	});

	it("shows a failed send's error in its row, and asks the API again on Refresh", () => {
		renderLog();

		expect(screen.getByTitle("Mailbox does not exist")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
		expect(refetch).toHaveBeenCalledOnce();
	});

	it("draws each send as a card at phone width, with the error of one that failed", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderLog();

		expect(screen.getByText("Reset your password")).toBeTruthy();
		expect(screen.getByText("Mailbox does not exist")).toBeTruthy();
	});

	it("draws a placeholder while the first page loads, and says when it could not load", () => {
		answer = { data: undefined, isLoading: true, error: null };
		renderLog();
		expect(screen.queryByRole("heading", { name: "Email Log" })).toBeNull();
		cleanup();

		answer = { data: undefined, isLoading: false, error: new Error("down") };
		renderLog();
		expect(screen.getByText(/Failed to load the email log/u)).toBeTruthy();
	});
});
