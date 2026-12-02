// @vitest-environment jsdom
// The support access console: requesting access to a merchant (the owner approves it in the merchant portal), every
// grant with its state, access and expiry (a former account named as such), revoking a grant that is not over yet,
// the status filter in the URL, and the phone-width cards. The request form is a probe: it has its own suite.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { ApiPaginatedMetaSchema, SupportAccessGrantDetailSchema, type SupportAccessGrantDetail, type SupportAccessGrantRequestInput } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";

import { isRevocable, SupportAccessConsole } from "../support-access-console";

interface RevokeOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface FilterHandler {
	current: ((filterKey: string, value: string | null) => void) | undefined;
}

const { requested, revoked, toastSuccess, toastError } = vi.hoisted(() => ({
	requested: vi.fn<(input: SupportAccessGrantRequestInput) => Promise<void>>(),
	revoked: vi.fn<(input: { readonly grantId: string }) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));
const filterHandler: FilterHandler = { current: undefined };

/** How the next revoke ends: done, or refused with this error. */
let revokeOutcome: "done" | Error = "done";
let grants: readonly SupportAccessGrantDetail[] = [];
/** Whether the list has answered yet (false: the first page is still loading). */
let listAnswered = true;

function listQuery(): object {
	if (!listAnswered) {
		return { data: undefined, isLoading: true, isFetching: true, error: null };
	}
	return {
		data: {
			data: grants,
			meta: ApiPaginatedMetaSchema.parse({
				correlationId: "fixture",
				timestamp: 0,
				limit: 25,
				total: grants.length,
				page: 1,
				totalPages: 1,
				nextCursor: null,
				hasNext: false,
				hasPrevious: false,
			}),
		},
		isLoading: false,
		isFetching: false,
		error: null,
	};
}

function revokeMutation(options: RevokeOptions): object {
	return {
		isPending: false,
		mutate: (input: { readonly grantId: string }): void => {
			revoked(input);
			if (revokeOutcome === "done") {
				void options.onSuccess();
			} else {
				options.onError(revokeOutcome);
			}
		},
	};
}

/** Like TanStack: a refused request reaches the mutation's onError, and the caller's await rejects too. */
function requestMutation(options: { readonly onError: (error: Error) => void }): object {
	return {
		isPending: false,
		mutateAsync: async (input: SupportAccessGrantRequestInput): Promise<void> => {
			try {
				await requested(input);
			} catch (error) {
				options.onError(error instanceof Error ? error : new Error("refused"));
				throw error;
			}
		},
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			supportAccess: {
				list: { useQuery: listQuery },
				request: { useMutation: requestMutation },
				revoke: { useMutation: revokeMutation },
			},
		},
	}),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));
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

const REQUEST: SupportAccessGrantRequestInput = {
	tenantId: "0193f2c4-0000-7000-8000-00000000a0a1",
	mode: "READ_ONLY",
	durationMinutes: 60,
	reason: "Customer cannot redeem",
};

/** The request form, replaced by a button that submits one known request (and keeps a refusal from escaping). */
function RequestFormProbe({ onRequest }: { readonly onRequest: (request: SupportAccessGrantRequestInput) => Promise<void> }): React.JSX.Element {
	const submit = React.useCallback((): void => {
		onRequest(REQUEST).catch((): void => undefined);
	}, [onRequest]);
	return (
		<button type="button" onClick={submit}>
			Submit request
		</button>
	);
}

vi.mock("../support-access-request-form", () => ({ SupportAccessRequestForm: RequestFormProbe }));

function grant(fields: Partial<SupportAccessGrantDetail> & Pick<SupportAccessGrantDetail, "id" | "status">): SupportAccessGrantDetail {
	return SupportAccessGrantDetailSchema.parse({
		tenantId: "0193f2c4-0000-7000-8000-00000000a0a1",
		mode: "READ_ONLY",
		expiresAt: 1_790_000_000_000,
		createdAt: 1_789_990_000_000,
		tenant: { id: "0193f2c4-0000-7000-8000-00000000a0a1", slug: "sunrise-cafe", displayName: "Sunrise Cafe" },
		supportUser: { id: "0193f2c4-0000-7000-8000-00000000b0b1", fullName: "Sam Support", email: "sam@example.com" },
		approvedBy: null,
		reason: "Customer cannot redeem",
		ticketRef: null,
		revokedAt: null,
		...fields,
	});
}

const ACTIVE = grant({ id: "0193f2c4-0000-7000-8000-00000000c0c1", status: "ACTIVE", mode: "WRITE_ELEVATED" });
const EXPIRED = grant({ id: "0193f2c4-0000-7000-8000-00000000c0c2", status: "EXPIRED", supportUser: null });

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	const [queryClient] = React.useState((): QueryClient => new QueryClient());
	return (
		<QueryClientProvider client={queryClient}>
			<ClientTestProviders>{children}</ClientTestProviders>
		</QueryClientProvider>
	);
}

function renderConsole(): void {
	render(<SupportAccessConsole />, { wrapper: Providers });
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/users/support-access");
	grants = [ACTIVE, EXPIRED];
	listAnswered = true;
	revokeOutcome = "done";
	requested.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("SupportAccessConsole", () => {
	it("lists every grant with its state, access and holder, and offers revoke only while one is not over", () => {
		renderConsole();

		expect(screen.getByText("Read and write")).toBeTruthy();
		expect(screen.getByText("Read only")).toBeTruthy();
		expect(screen.getByText("Former account")).toBeTruthy();
		expect(screen.getAllByRole("button", { name: "Revoke access to Sunrise Cafe" })).toHaveLength(1);
		expect(isRevocable(ACTIVE)).toBe(true);
		expect(isRevocable(EXPIRED)).toBe(false);
	});

	it("revokes a grant, and says when the revoke was refused", async () => {
		renderConsole();

		fireEvent.click(screen.getByRole("button", { name: "Revoke access to Sunrise Cafe" }));
		expect(revoked).toHaveBeenCalledWith({ grantId: ACTIVE.id });
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Support access revoked" });
		});

		revokeOutcome = new ApiError({ message: "over", error: "SUPPORT_ACCESS_GRANT_NOT_REVOCABLE", statusCode: 409 });
		fireEvent.click(screen.getByRole("button", { name: "Revoke access to Sunrise Cafe" }));
		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not revoke the grant" }));
	});

	it("requests access, and says when the request was refused", async () => {
		renderConsole();

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
			await Promise.resolve();
		});
		expect(requested).toHaveBeenCalledWith(REQUEST);
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Access requested", description: "The merchant's owner must approve it before it works." });
		});

		requested.mockRejectedValue(new ApiError({ message: "busy", error: "SUPPORT_ACCESS_GRANT_EXISTS", statusCode: 409 }));
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
			await Promise.resolve();
		});
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not request access" }));
		});
	});

	it("filters the grants by status in the URL, ignoring other filters and clearing an unknown status", async () => {
		renderConsole();
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		act((): void => {
			choose("status", "ACTIVE");
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("status"))).toBe("ACTIVE");

		act((): void => {
			choose("mode", "READ_ONLY");
			choose("status", null);
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("status"))).toBeNull();
	});

	it("clears a status filter that hides every grant in one press", async () => {
		window.history.replaceState(null, "", `/users/support-access?${listFilterKey("status")}=REVOKED`);
		grants = [];
		renderConsole();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		expect(new URLSearchParams(window.location.search).get(listFilterKey("status"))).toBeNull();
	});

	it("lists no grants while the first page loads", () => {
		listAnswered = false;
		renderConsole();

		expect(screen.queryByText("Sunrise Cafe")).toBeNull();
	});

	it("draws each grant as a card at phone width", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderConsole();

		const cards = screen.getAllByText("Sunrise Cafe");
		expect(cards.length).toBeGreaterThanOrEqual(2);
		expect(screen.getByText("sam@example.com")).toBeTruthy();
		expect(within(document.body).getByText("—")).toBeTruthy();
	});
});
