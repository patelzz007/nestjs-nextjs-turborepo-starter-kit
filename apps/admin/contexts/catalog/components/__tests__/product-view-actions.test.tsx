// @vitest-environment jsdom
// The products table's actions (product-view.test.tsx covers permissions and the URL's filters): view, edit and
// delete from a row's menu; deleting the ticked rows — one, several, or every matching row across pages — and saying
// how each delete went; the two select filters in the URL; the phone cards; and a list that could not load.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import type { DataTableBulkSelectionContext } from "@workspace/ui/components/data-table";
import { ApiPaginatedMetaSchema, PERMISSION, ProductSchema, type ApiPaginatedMeta, type Product } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ResourceTableBulkOptions } from "@/lib/data-table/capabilities";
import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";
import { ROUTES } from "@/lib/routes";

import ProductView from "../product-view";

interface MutationOptions {
	readonly onSuccess: (result: { readonly data: { readonly deletedCount: number } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** What the view handed its table, captured so a test can act as the table would. */
interface TableHandles {
	onFilterChange: ((filterKey: string, value: string | null) => void) | undefined;
	onBulkDelete: ((rows: Product[], context: DataTableBulkSelectionContext) => void | Promise<void>) | undefined;
	onClearFilters: (() => void) | undefined;
}

const { push, deleted, bulkDeleted, toastSuccess, toastError, fetchPage } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	deleted: vi.fn<(input: { readonly id: string }) => void>(),
	bulkDeleted: vi.fn<(input: { readonly ids: readonly string[] }) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	fetchPage: vi.fn<(input: { readonly page?: number }) => Promise<{ readonly data: readonly Product[]; readonly meta: ApiPaginatedMeta }>>(),
}));
const handles: TableHandles = { onFilterChange: undefined, onBulkDelete: undefined, onClearFilters: undefined };

/** How the next delete ends: done, or refused with this error. */
let outcome: "done" | Error = "done";
/** How many products the next bulk delete reports removed. */
let bulkDeletedCount = 3;
let listError = false;

function product(index: number, fields: Partial<Product> = {}): Product {
	return ProductSchema.parse({
		id: `6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a${String(index).padStart(2, "0")}`,
		brand: null,
		categoryId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
		compareAtPrice: null,
		description: null,
		imageUrl: null,
		isActive: true,
		isFeatured: false,
		name: `Product ${String(index)}`,
		price: 12,
		shortDescription: null,
		sku: `SKU-${String(index)}`,
		slug: `product-${String(index)}`,
		stockQuantity: 5,
		weightGrams: null,
		version: 1,
		deletedAt: null,
		createdAt: 1_786_300_000_000,
		updatedAt: 1_786_300_000_000,
		...fields,
	});
}

const LATTE = product(1, { name: "Latte" });
const MOCHA = product(2, { name: "Mocha", isActive: false, isFeatured: true });
const ROWS: readonly Product[] = [LATTE, MOCHA];

function meta(hasNext: boolean): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "fixture",
		timestamp: 0,
		limit: 20,
		total: 2,
		page: 1,
		totalPages: 1,
		nextCursor: null,
		hasNext,
		hasPrevious: false,
	});
}

function listQuery(): object {
	return { data: listError ? undefined : { data: ROWS, meta: meta(false) }, isLoading: false, isError: listError, isFetching: false };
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
			product: {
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
			handles.onClearFilters = options.onClearFilters;
			return actual.useUrlListPaging(options);
		},
	};
});
vi.mock("@/lib/data-table/capabilities", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/data-table/capabilities")>();
	return {
		...actual,
		buildResourceTableBulk: (options: ResourceTableBulkOptions<Product>): ReturnType<typeof actual.buildResourceTableBulk<Product>> => {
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
				<SessionAbilityProvider capabilities={[PERMISSION.PRODUCT.READ, PERMISSION.PRODUCT.CREATE, PERMISSION.PRODUCT.UPDATE, PERMISSION.PRODUCT.DELETE]} namespace="platform">
					{children}
				</SessionAbilityProvider>
			</ClientTestProviders>
		</QueryClientProvider>
	);
}

function renderView(): void {
	render(<ProductView />, { wrapper: Providers });
}

function openRowMenu(row: number): void {
	const menu = screen.getAllByRole("button", { name: "Open product row menu" }).at(row);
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

/** Runs the table's bulk delete on `rows` as the table would, then confirms it. */
async function bulkDelete(rows: Product[], context: DataTableBulkSelectionContext): Promise<void> {
	const onBulkDelete = handles.onBulkDelete;
	if (onBulkDelete === undefined) {
		throw new Error("The table took no bulk delete");
	}
	let finished: Promise<void> | void = undefined;
	act((): void => {
		finished = onBulkDelete(rows, context);
	});
	await confirmDelete();
	await act(async (): Promise<void> => {
		await finished;
	});
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/catalog/products");
	outcome = "done";
	listError = false;
	bulkDeletedCount = 3;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("ProductView row actions", () => {
	it("opens a product and its editor from the row menu", () => {
		renderView();

		openRowMenu(0);
		fireEvent.click(screen.getByRole("menuitem", { name: /View/u }));
		openRowMenu(1);
		fireEvent.click(screen.getByRole("menuitem", { name: /Edit/u }));

		expect(push).toHaveBeenNthCalledWith(1, ROUTES.catalog.products.detail(LATTE.id));
		expect(push).toHaveBeenNthCalledWith(2, ROUTES.catalog.products.edit(MOCHA.id));
	});

	it("deletes a product once confirmed, and says when the delete failed", async () => {
		renderView();

		openRowMenu(0);
		fireEvent.click(screen.getByRole("menuitem", { name: /Delete/u }));
		await confirmDelete();
		expect(deleted).toHaveBeenCalledWith({ id: LATTE.id });
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Product deleted", description: "The product was removed." });
		});

		outcome = new Error("Product is in an order");
		openRowMenu(1);
		fireEvent.click(screen.getByRole("menuitem", { name: /Delete/u }));
		await confirmDelete();
		expect(toastError).toHaveBeenCalledWith({ title: "Delete failed", description: "Product is in an order" });
	});
});

describe("ProductView bulk delete", () => {
	it("deletes one ticked product on its own", async () => {
		renderView();

		await bulkDelete([LATTE], { scope: "page", totalMatchingRows: 1 });

		expect(deleted).toHaveBeenCalledWith({ id: LATTE.id });
		expect(bulkDeleted).not.toHaveBeenCalled();
	});

	it("deletes several ticked products at once, counting them in the toast", async () => {
		renderView();

		await bulkDelete([LATTE, MOCHA], { scope: "page", totalMatchingRows: 2 });

		expect(bulkDeleted).toHaveBeenCalledWith({ ids: [LATTE.id, MOCHA.id] });
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "3 products deleted", description: "The selected products were removed." });
		});
	});

	it("deletes every matching product across pages", async () => {
		const third = product(3);
		fetchPage.mockResolvedValueOnce({ data: [LATTE, MOCHA], meta: meta(true) }).mockResolvedValueOnce({ data: [third], meta: meta(false) });
		renderView();

		await bulkDelete([LATTE], { scope: "all-matching", totalMatchingRows: 3 });

		expect(bulkDeleted).toHaveBeenCalledWith({ ids: [LATTE.id, MOCHA.id, third.id] });
	});

	it("says when a bulk delete failed", async () => {
		outcome = new Error("Database is read-only");
		renderView();
		const onBulkDelete = handles.onBulkDelete;
		if (onBulkDelete === undefined) {
			throw new Error("The table took no bulk delete");
		}

		act((): void => {
			void onBulkDelete([LATTE, MOCHA], { scope: "page", totalMatchingRows: 2 });
		});
		await confirmDelete();

		expect(toastError).toHaveBeenCalledWith({ title: "Bulk delete failed", description: "Database is read-only" });
	});
});

describe("ProductView text filters", () => {
	it("writes the search, category id and brand to the URL, and clears every filter at once", async () => {
		renderView();
		fireEvent.change(screen.getByLabelText("Category Id"), { target: { value: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d" } });
		fireEvent.change(screen.getByLabelText("Brand"), { target: { value: "Acme" } });
		fireEvent.change(screen.getByPlaceholderText(/search/iu), { target: { value: "latte" } });
		await waitFor(async (): Promise<void> => {
			await flushUrlUpdates();
			const params = new URLSearchParams(window.location.search);
			expect([params.get("search"), params.get(listFilterKey("categoryId")), params.get(listFilterKey("brand", "contains"))]).toEqual([
				"latte",
				"1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
				"Acme",
			]);
		});

		act((): void => {
			handles.onClearFilters?.();
		});
		await flushUrlUpdates();
		expect(window.location.search).toBe("");
	});

	it("counts a bulk delete that removed one product in the singular", async () => {
		bulkDeletedCount = 1;
		renderView();
		await bulkDelete([LATTE, MOCHA], { scope: "page", totalMatchingRows: 2 });
		expect(toastSuccess).toHaveBeenCalledWith(expect.objectContaining({ title: "1 product deleted" }));
	});
});

describe("ProductView table", () => {
	it("puts the active and featured filters in the URL, clearing either back to all", async () => {
		renderView();
		const choose = handles.onFilterChange;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		// One filter at a time, as the table's menu sets them.
		for (const [column, value] of [
			["isActive", "true"],
			["isFeatured", "false"],
		]) {
			act((): void => {
				choose(column ?? "", value ?? null);
			});
			await flushUrlUpdates();
		}
		let params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("isActive")), params.get(listFilterKey("isFeatured"))]).toEqual(["true", "false"]);

		for (const column of ["isActive", "isFeatured"]) {
			act((): void => {
				choose(column, null);
			});
			await flushUrlUpdates();
		}
		params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("isActive")), params.get(listFilterKey("isFeatured"))]).toEqual([null, null]);
	});

	it("draws each product as a card at phone width", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderView();

		expect(screen.getByText("SKU-1")).toBeTruthy();
		expect(screen.getByText("Inactive")).toBeTruthy();
		expect(screen.getByText("Yes")).toBeTruthy();
	});

	it("says when the products could not load", () => {
		listError = true;
		renderView();

		expect(screen.getByText("Could not load products. Clear search or filters and try again.")).toBeTruthy();
	});
});
