// @vitest-environment jsdom
// The catalog's create and edit pages, through their real forms: a new product or category is created and opened;
// an edit sends the version it was loaded at (and says so when someone else saved first); a refused write says why;
// the edit page waits for its item and says when it could not load. The category picker is a probe: it has its own
// suite.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { ApiErrorCodes, ProductSchema, SampleCategorySchema, type Product, type SampleCategory } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ROUTES } from "@/lib/routes";

import { CreateCategoryView, EditCategoryView } from "../category-editor";
import { CreateProductView, EditProductView } from "../product-editor";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: { readonly id: string; readonly name: string } }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

const { sent, push, toastSuccess, toastError } = vi.hoisted(() => ({
	sent: vi.fn<(mutation: string, input: object) => void>(),
	push: vi.fn<(href: string) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));

const CATEGORY_ID = "0193f2c4-0000-7000-8000-0000000c0001";
const PRODUCT_ID = "0193f2c4-0000-7000-8000-0000000c0002";

const PRODUCT: Product = ProductSchema.parse({
	id: PRODUCT_ID,
	brand: "Acme",
	categoryId: CATEGORY_ID,
	compareAtPrice: null,
	description: null,
	imageUrl: null,
	isActive: true,
	isFeatured: false,
	name: "Espresso",
	price: 4.5,
	shortDescription: null,
	sku: "ESP-1",
	slug: "espresso",
	stockQuantity: 10,
	weightGrams: null,
	version: 3,
	deletedAt: null,
	createdAt: 0,
	updatedAt: 0,
});
const CATEGORY: SampleCategory = SampleCategorySchema.parse({
	id: CATEGORY_ID,
	description: null,
	isActive: true,
	name: "Coffee",
	slug: "coffee",
	sortOrder: 1,
	version: 5,
	deletedAt: null,
	createdAt: 0,
	updatedAt: 0,
});

/** How the next write ends: saved, or refused with this error. */
let outcome: "saved" | Error = "saved";
/** Whether a write is on its way. */
let isWriting = false;
let detail: { readonly data: { readonly data: Product | SampleCategory } | undefined; readonly isError: boolean } = { data: undefined, isError: false };

function writeFor(name: string): { readonly useMutation: (options: MutationOptions) => object } {
	return {
		useMutation: (options: MutationOptions): object => ({
			isPending: isWriting,
			mutate: (input: { readonly name: string }): void => {
				sent(name, input);
				if (outcome === "saved") {
					void options.onSuccess({ data: { id: name.startsWith("product") ? PRODUCT_ID : CATEGORY_ID, name: input.name } });
				} else {
					options.onError(outcome);
				}
			},
		}),
	};
}

function detailQuery(): typeof detail {
	return detail;
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			product: { create: writeFor("product.create"), update: writeFor("product.update"), detail: { useQuery: detailQuery } },
			sampleCategory: { create: writeFor("category.create"), update: writeFor("category.update"), detail: { useQuery: detailQuery } },
		},
	}),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));

/** The category picker, replaced by a text box that takes a category id. */
/** Stands in for the server-searched picker; named by its floating `label`, as the real one is. */
function CategoryPickerProbe({
	id,
	label,
	value,
	onChange,
}: {
	readonly id: string;
	readonly label?: string | undefined;
	readonly value: string;
	readonly onChange: (categoryId: string) => void;
}): React.JSX.Element {
	const handleChange = React.useCallback(
		(event: React.ChangeEvent<HTMLInputElement>): void => {
			onChange(event.target.value);
		},
		[onChange],
	);
	return <input id={id} aria-label={label} value={value} onChange={handleChange} />;
}

vi.mock("@/contexts/catalog/components/catalog/category-picker", () => ({ CategoryPicker: CategoryPickerProbe }));

function Providers({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	const [queryClient] = React.useState((): QueryClient => new QueryClient());
	return (
		<QueryClientProvider client={queryClient}>
			<ClientTestProviders>{children}</ClientTestProviders>
		</QueryClientProvider>
	);
}

function type(label: string, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function submit(name: string): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	outcome = "saved";
	isWriting = false;
	detail = { data: undefined, isError: false };
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("CreateProductView", () => {
	it("creates a product from the form, then opens it", async () => {
		render(<CreateProductView />, { wrapper: Providers });

		type("Name", "Espresso");
		type("Slug", "espresso");
		type("SKU", "ESP-1");
		type("Category", CATEGORY_ID);
		type("Price", "4.50");
		await submit("Create product");

		await vi.waitFor((): void => {
			expect(sent).toHaveBeenCalledWith("product.create", expect.objectContaining({ name: "Espresso", sku: "ESP-1", price: 4.5, categoryId: CATEGORY_ID }));
		});
		await vi.waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.catalog.products.detail(PRODUCT_ID));
		});
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Product created", description: "Espresso" });
	});

	it("says why a create was refused", async () => {
		outcome = new ApiError({ message: "taken", error: "CONFLICT", statusCode: 409 });
		render(<CreateProductView />, { wrapper: Providers });

		type("Name", "Espresso");
		type("Slug", "espresso");
		type("SKU", "ESP-1");
		type("Category", CATEGORY_ID);
		type("Price", "4.50");
		await submit("Create product");

		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not create the product" }));
		});
	});
});

describe("EditProductView", () => {
	it("waits for the product, and says when it could not load", () => {
		render(<EditProductView id={PRODUCT_ID} />, { wrapper: Providers });
		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
		cleanup();

		detail = { data: undefined, isError: true };
		render(<EditProductView id={PRODUCT_ID} />, { wrapper: Providers });
		expect(screen.getByRole("alert").textContent).toBe("Could not load this product.");
	});

	it("saves the product at the version it was loaded at, and says when someone else saved first", async () => {
		detail = { data: { data: PRODUCT }, isError: false };
		render(<EditProductView id={PRODUCT_ID} />, { wrapper: Providers });
		expect(screen.getByRole("heading", { name: "Edit Espresso" })).toBeTruthy();

		await submit("Save changes");
		await vi.waitFor((): void => {
			expect(sent).toHaveBeenCalledWith("product.update", expect.objectContaining({ id: PRODUCT_ID, version: 3 }));
		});
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Product saved", description: "Espresso" });
		});

		outcome = new ApiError({ message: "stale", error: ApiErrorCodes.CONFLICT, statusCode: 409 });
		await submit("Save changes");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(
				expect.objectContaining({
					title: "Could not save the product",
					description: "Someone else changed this product while you were editing. Reload the page to edit the latest version.",
				}),
			);
		});
	});
});

describe("while a write is on its way", () => {
	it("says the product or category is saving, and keeps the button from a second press", () => {
		isWriting = true;
		render(<CreateProductView />, { wrapper: Providers });
		expect(screen.getByRole("button", { name: "Saving…" })).toHaveProperty("disabled", true);
		cleanup();

		render(<CreateCategoryView />, { wrapper: Providers });
		expect(screen.getByRole("button", { name: "Saving…" })).toHaveProperty("disabled", true);
	});
});

describe("CreateCategoryView and EditCategoryView", () => {
	it("creates a category, then opens it; and says why a create was refused", async () => {
		render(<CreateCategoryView />, { wrapper: Providers });
		type("Name", "Coffee");
		type("Slug", "coffee");
		await submit("Create category");
		await vi.waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.catalog.categories.detail(CATEGORY_ID));
		});

		outcome = new ApiError({ message: "taken", error: "CONFLICT", statusCode: 409 });
		await submit("Create category");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not create the category" }));
		});
	});

	it("waits for the category, saves it at its version, and says when it could not load or save", async () => {
		render(<EditCategoryView id={CATEGORY_ID} />, { wrapper: Providers });
		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
		cleanup();

		detail = { data: undefined, isError: true };
		render(<EditCategoryView id={CATEGORY_ID} />, { wrapper: Providers });
		expect(screen.getByRole("alert").textContent).toBe("Could not load this category.");
		cleanup();

		detail = { data: { data: CATEGORY }, isError: false };
		render(<EditCategoryView id={CATEGORY_ID} />, { wrapper: Providers });
		await submit("Save changes");
		await vi.waitFor((): void => {
			expect(sent).toHaveBeenCalledWith("category.update", expect.objectContaining({ id: CATEGORY_ID, version: 5 }));
		});

		outcome = new ApiError({ message: "stale", error: ApiErrorCodes.CONFLICT, statusCode: 409 });
		await submit("Save changes");
		await vi.waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save the category" }));
		});
	});
});
