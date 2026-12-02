// @vitest-environment jsdom
// The categories table's actions (sample-category-view.test.tsx covers permissions, the query and sorting): view,
// edit and delete from a row's menu; deleting the ticked rows — one, several, or every matching row across pages —
// and saying how each delete went; the active filter in the URL; the phone cards; and a list that could not load.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import type { DataTableBulkSelectionContext } from "@workspace/ui/components/data-table";
import { ApiPaginatedMetaSchema, PERMISSION, SampleCategorySchema, type ApiPaginatedMeta, type SampleCategory } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResourceTableBulkOptions } from "@/lib/data-table/capabilities";
import { TABLE_TEXT_DEBOUNCE_MS } from "@/lib/data-table/use-table-text-draft";
import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";
import { ROUTES } from "@/lib/routes";

import SampleCategoryView from "../sample-category-view";

interface MutationOptions {
	readonly onSuccess: (result: { readonly data: { readonly deletedCount: number } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** What the view handed its table, captured so a test can act as the table would. */
interface TableHandles {
	onFilterChange: ((filterKey: string, value: string | null) => void) | undefined;
	onBulkDelete: ((rows: SampleCategory[], context: DataTableBulkSelectionContext) => void | Promise<void>) | undefined;
}

const { push, deleted, bulkDeleted, toastSuccess, toastError, fetchPage } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	deleted: vi.fn<(input: { readonly id: string }) => void>(),
	bulkDeleted: vi.fn<(input: { readonly ids: readonly string[] }) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	fetchPage: vi.fn<(input: { readonly page?: number }) => Promise<{ readonly data: readonly SampleCategory[]; readonly meta: ApiPaginatedMeta }>>(),
}));
const handles: TableHandles = { onFilterChange: undefined, onBulkDelete: undefined };

/** How the next delete ends: done, or refused with this error. */
let outcome: "done" | Error = "done";
let listError = false;
/** How many rows the next bulk delete reports it removed (one when the others were already gone). */
let bulkDeletedCount = 2;
/** The rows the list answers with. */
let listRows: readonly SampleCategory[] = [];

function category(index: number, fields: Partial<SampleCategory> = {}): SampleCategory {
	return SampleCategorySchema.parse({
		id: `1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c${String(index).padStart(2, "0")}`,
		description: null,
		isActive: true,
		name: `Category ${String(index)}`,
		slug: `category-${String(index)}`,
		sortOrder: index,
		version: 1,
		deletedAt: null,
		createdAt: 1_786_300_000_000,
		updatedAt: 1_786_300_000_000,
		...fields,
	});
}

const COFFEE = category(1, { name: "Coffee" });
const TEA = category(2, { name: "Tea", isActive: false });
const ROWS: readonly SampleCategory[] = [COFFEE, TEA];

function meta(hasNext: boolean): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({ correlationId: "fixture", timestamp: 0, limit: 20, total: 2, page: 1, totalPages: 1, nextCursor: null, hasNext, hasPrevious: false });
}

function listQuery(): object {
	return { data: listError ? undefined : { data: listRows, meta: meta(false) }, isLoading: false, isError: listError, isFetching: false };
}

function deleteMutation(
	record: (input: { readonly id: string } & { readonly ids: readonly string[] }) => void,
	deletedCount: () => number,
): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutateAsync: async (input: { readonly id: string } & { readonly ids: readonly string[] }): Promise<void> => {
			record(input);
			if (outcome === "done") {
				await options.onSuccess({ data: { deletedCount: deletedCount() } });
				return;
			}
			options.onError(outcome);
			throw outcome;
		},
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			sampleCategory: {
				list: { useQuery: listQuery, fetchOrThrow: fetchPage },
				delete: { useMutation: deleteMutation(deleted, (): number => 1) },
				bulkDelete: { useMutation: deleteMutation(bulkDeleted, (): number => bulkDeletedCount) },
			},
		},
	}),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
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
			handles.onFilterChange = options.onFilterChange;
			return actual.useUrlListPaging(options);
		},
	};
});
vi.mock("@/lib/data-table/capabilities", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/data-table/capabilities")>();
	return {
		...actual,
		buildResourceTableBulk: (options: ResourceTableBulkOptions<SampleCategory>): ReturnType<typeof actual.buildResourceTableBulk<SampleCategory>> => {
			handles.onBulkDelete = options.onDelete;
			return actual.buildResourceTableBulk(options);
		},
	};
});

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	const [queryClient] = React.useState((): QueryClient => new QueryClient());
	return (
		<QueryClientProvider client={queryClient}>
			<ClientTestProviders>
				<SessionAbilityProvider
					capabilities={[PERMISSION.SAMPLE_CATEGORY.READ, PERMISSION.SAMPLE_CATEGORY.CREATE, PERMISSION.SAMPLE_CATEGORY.UPDATE, PERMISSION.SAMPLE_CATEGORY.DELETE]}
					namespace="platform">
					{children}
				</SessionAbilityProvider>
			</ClientTestProviders>
		</QueryClientProvider>
	);
}

function renderView(): void {
	render(<SampleCategoryView />, { wrapper: Providers });
}

function openRowMenu(row: number): void {
	const menu = screen.getAllByRole("button", { name: "Open category row menu" }).at(row);
	if (menu === undefined) {
		throw new Error(`No row ${String(row)}`);
	}
	fireEvent.click(menu);
}

async function confirmDelete(): Promise<void> {
	const dialog = await screen.findByRole("alertdialog");
	await act(async (): Promise<void> => {
		fireEvent.click(within(dialog).getByRole("button", { name: /Delete/u }));
		await Promise.resolve();
	});
}

/** Starts the table's bulk delete on `rows` as the table would, and confirms it. */
async function bulkDelete(rows: SampleCategory[], context: DataTableBulkSelectionContext): Promise<void> {
	const onBulkDelete = handles.onBulkDelete;
	if (onBulkDelete === undefined) {
		throw new Error("The table took no bulk delete");
	}
	act((): void => {
		void onBulkDelete(rows, context);
	});
	await confirmDelete();
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/catalog/categories");
	outcome = "done";
	listError = false;
	bulkDeletedCount = 2;
	listRows = ROWS;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("SampleCategoryView row actions", () => {
	it("opens a category and its editor from the row menu", () => {
		renderView();

		openRowMenu(0);
		fireEvent.click(screen.getByRole("menuitem", { name: /View/u }));
		openRowMenu(1);
		fireEvent.click(screen.getByRole("menuitem", { name: /Edit/u }));

		expect(push).toHaveBeenNthCalledWith(1, ROUTES.catalog.categories.detail(COFFEE.id));
		expect(push).toHaveBeenNthCalledWith(2, ROUTES.catalog.categories.edit(TEA.id));
	});

	it("deletes a category once confirmed, and says when the delete failed", async () => {
		renderView();

		openRowMenu(0);
		fireEvent.click(screen.getByRole("menuitem", { name: /Delete/u }));
		await confirmDelete();
		expect(deleted).toHaveBeenCalledWith({ id: COFFEE.id });

		outcome = new Error("Category has products");
		openRowMenu(1);
		fireEvent.click(screen.getByRole("menuitem", { name: /Delete/u }));
		await confirmDelete();
		expect(toastError).toHaveBeenCalledWith({ title: "Delete failed", description: "Category has products" });
	});
});

describe("SampleCategoryView bulk delete", () => {
	it("deletes one ticked category on its own, and several at once", async () => {
		renderView();

		await bulkDelete([COFFEE], { scope: "page", totalMatchingRows: 1 });
		expect(deleted).toHaveBeenCalledWith({ id: COFFEE.id });

		await bulkDelete([COFFEE, TEA], { scope: "page", totalMatchingRows: 2 });
		expect(bulkDeleted).toHaveBeenCalledWith({ ids: [COFFEE.id, TEA.id] });
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "2 categories deleted", description: "The selected categories were removed." });
		});
	});

	it("deletes every matching category across pages", async () => {
		const third = category(3);
		fetchPage.mockResolvedValueOnce({ data: [COFFEE, TEA], meta: meta(true) }).mockResolvedValueOnce({ data: [third], meta: meta(false) });
		renderView();

		await bulkDelete([COFFEE], { scope: "all-matching", totalMatchingRows: 3 });

		await vi.waitFor((): void => {
			expect(bulkDeleted).toHaveBeenCalledWith({ ids: [COFFEE.id, TEA.id, third.id] });
		});
	});

	it("counts a bulk delete that removed one category in the singular", async () => {
		bulkDeletedCount = 1;
		renderView();

		await bulkDelete([COFFEE, TEA], { scope: "page", totalMatchingRows: 2 });

		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "1 category deleted", description: "The selected categories were removed." });
		});
	});

	it("says when a bulk delete failed", async () => {
		outcome = new Error("Database is read-only");
		renderView();

		await bulkDelete([COFFEE, TEA], { scope: "page", totalMatchingRows: 2 });

		expect(toastError).toHaveBeenCalledWith({ title: "Bulk delete failed", description: "Database is read-only" });
	});
});

describe("SampleCategoryView search", () => {
	it("searches by the typed text once typing pauses, back on the first page", async () => {
		vi.useFakeTimers();
		window.history.replaceState(null, "", "/catalog/categories?page=2");
		renderView();

		fireEvent.change(screen.getByRole("textbox", { name: "Search Categories" }), { target: { value: "tea" } });
		act((): void => {
			vi.advanceTimersByTime(TABLE_TEXT_DEBOUNCE_MS);
		});
		await flushUrlUpdates();
		vi.useRealTimers();

		expect(window.location.search).toBe("?search=tea");
	});

	it("clears a search and the active filter that hide every category in one press", async () => {
		window.history.replaceState(null, "", `/catalog/categories?search=nothing&${listFilterKey("isActive")}=false`);
		listRows = [];
		renderView();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});
});

describe("SampleCategoryView table", () => {
	it("puts the active filter in the URL, and ignores other columns", async () => {
		renderView();
		const choose = handles.onFilterChange;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		act((): void => {
			choose("isActive", "false");
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("isActive"))).toBe("false");

		act((): void => {
			choose("slug", "tea");
		});
		await flushUrlUpdates();
		act((): void => {
			choose("isActive", null);
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get(listFilterKey("isActive"))).toBeNull();
	});

	it("draws each category as a card at phone width", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderView();

		expect(screen.getByText("category-1")).toBeTruthy();
		expect(screen.getByText("Inactive")).toBeTruthy();
	});

	it("says when the categories could not load", () => {
		listError = true;
		renderView();

		expect(screen.getByText("Could not load categories. Clear search or filters and try again.")).toBeTruthy();
	});
});
