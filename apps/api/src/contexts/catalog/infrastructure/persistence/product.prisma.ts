// ============================================
// catalog/infrastructure/persistence/product.prisma.ts — product rows ↔ the API contract
// ============================================
// Pure functions only: the row → `Product` mapping, create / update input → Prisma data, and the list whitelist
// (filters, search, sort columns, keyset). The service runs the queries; these functions keep the column knowledge in
// one place (Single Responsibility) and are unit-tested without a database.

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import { productListQuery, type CreateProductInput, type Product, type ProductListQuery, type ProductListSortField, type UpdateProductInput } from "@workspace/shared";

import {
	buildListOrder,
	defineKeyset,
	fieldWhere,
	toPrismaComparableFilter,
	toPrismaEqualityFilter,
	toPrismaNullableBooleanFilter,
	toPrismaNullableComparableFilter,
	toPrismaNullableStringFilter,
	type ListKeyset,
	type ListOrder,
	type SortColumns,
} from "@kit/database";

/** A full `Product` row as Prisma returns it. */
export type ProductRow = Prisma.ProductGetPayload<Prisma.ProductDefaultArgs>;

/**
 * The API's `Product` for a row: numbers for the Decimal prices and BigInt timestamps, defaults for nullable flags.
 *
 * Where: every read and write of the product service. Principle: a pure mapper (no I/O).
 *
 * @param row - The database row.
 * @returns The contract shape the controllers return.
 */
export function toProduct(row: ProductRow): Product {
	return {
		id: row.id,
		brand: row.brand,
		categoryId: row.categoryId,
		compareAtPrice: row.compareAtPrice === null ? null : Number(row.compareAtPrice),
		description: row.description,
		imageUrl: row.imageUrl,
		isActive: row.isActive ?? true,
		isFeatured: row.isFeatured ?? false,
		name: row.name,
		price: Number(row.price),
		shortDescription: row.shortDescription,
		sku: row.sku,
		slug: row.slug,
		stockQuantity: row.stockQuantity ?? 0,
		weightGrams: row.weightGrams,
		version: row.version,
		deletedAt: row.deletedAt === null ? null : Number(row.deletedAt),
		createdAt: Number(row.createdAt),
		updatedAt: Number(row.updatedAt),
	};
}

/**
 * Create data for one product, connected to its category. Optional fields the caller did not send are omitted, so
 * Prisma applies the column default.
 *
 * @param input - The validated create body.
 * @returns Prisma's create data.
 */
export function toProductCreateData(input: CreateProductInput): Prisma.ProductCreateInput {
	return {
		...(input.brand === undefined ? {} : { brand: input.brand }),
		category: { connect: { id: input.categoryId } },
		...(input.compareAtPrice === undefined ? {} : { compareAtPrice: input.compareAtPrice }),
		...(input.description === undefined ? {} : { description: input.description }),
		...(input.imageUrl === undefined ? {} : { imageUrl: input.imageUrl }),
		...(input.isActive === undefined ? {} : { isActive: input.isActive }),
		...(input.isFeatured === undefined ? {} : { isFeatured: input.isFeatured }),
		name: input.name,
		price: input.price,
		...(input.shortDescription === undefined ? {} : { shortDescription: input.shortDescription }),
		sku: input.sku,
		slug: input.slug,
		...(input.stockQuantity === undefined ? {} : { stockQuantity: input.stockQuantity }),
		...(input.weightGrams === undefined ? {} : { weightGrams: input.weightGrams }),
	};
}

/**
 * Update data for one product: only the fields sent. It is an update-many input (the service runs one conditional,
 * versioned `updateManyAndReturn`), so the category is written as its foreign-key column. `version` is the
 * optimistic-lock token: it goes into the update's `where`, never into its data.
 *
 * @param input - The validated update body.
 * @returns Prisma's update data (without the version bump and timestamp, which the service adds).
 */
export function toProductUpdateData(input: UpdateProductInput): Prisma.ProductUncheckedUpdateManyInput {
	return {
		...(input.brand === undefined ? {} : { brand: input.brand }),
		...(input.categoryId === undefined ? {} : { categoryId: input.categoryId }),
		...(input.compareAtPrice === undefined ? {} : { compareAtPrice: input.compareAtPrice }),
		...(input.description === undefined ? {} : { description: input.description }),
		...(input.imageUrl === undefined ? {} : { imageUrl: input.imageUrl }),
		...(input.isActive === undefined ? {} : { isActive: input.isActive }),
		...(input.isFeatured === undefined ? {} : { isFeatured: input.isFeatured }),
		...(input.name === undefined ? {} : { name: input.name }),
		...(input.price === undefined ? {} : { price: input.price }),
		...(input.shortDescription === undefined ? {} : { shortDescription: input.shortDescription }),
		...(input.sku === undefined ? {} : { sku: input.sku }),
		...(input.slug === undefined ? {} : { slug: input.slug }),
		...(input.stockQuantity === undefined ? {} : { stockQuantity: input.stockQuantity }),
		...(input.weightGrams === undefined ? {} : { weightGrams: input.weightGrams }),
	};
}

// ── List query → Prisma (explicit field → column mapping; see docs/technical/api/list-queries.md) ──

/** Every whitelisted sort field mapped to its column. */
export const PRODUCT_SORT_COLUMNS: SortColumns<ProductListSortField, Prisma.ProductOrderByWithRelationInput> = {
	name: (direction) => ({ name: direction }),
	price: (direction) => ({ price: direction }),
	compareAtPrice: (direction) => ({ compareAtPrice: direction }),
	sku: (direction) => ({ sku: direction }),
	slug: (direction) => ({ slug: direction }),
	stockQuantity: (direction) => ({ stockQuantity: direction }),
	createdAt: (direction) => ({ createdAt: direction }),
};

/** The search: brand, name, sku or slug contains the text (case-insensitive). */
function buildSearchWhere(search: string): Prisma.ProductWhereInput {
	return {
		OR: [
			{ brand: { contains: search, mode: "insensitive" } },
			{ name: { contains: search, mode: "insensitive" } },
			{ sku: { contains: search, mode: "insensitive" } },
			{ slug: { contains: search, mode: "insensitive" } },
		],
	};
}

/**
 * The list's `where`: live rows only, one explicit column per whitelisted filter, and the search.
 *
 * @param query - The validated list query.
 * @returns One `AND` of every condition.
 */
export function buildProductListWhere(query: ProductListQuery): Prisma.ProductWhereInput {
	const filter = query.filter;
	const conditions: Prisma.ProductWhereInput[] = [
		{ deletedAt: null },
		...fieldWhere(toPrismaNullableBooleanFilter(filter?.isActive), (isActive) => ({ isActive })),
		...fieldWhere(toPrismaNullableBooleanFilter(filter?.isFeatured), (isFeatured) => ({ isFeatured })),
		...fieldWhere(toPrismaEqualityFilter(filter?.categoryId), (categoryId) => ({ categoryId })),
		...fieldWhere(toPrismaNullableStringFilter(filter?.brand), (brand) => ({ brand })),
		...fieldWhere(toPrismaComparableFilter(filter?.price), (price) => ({ price })),
		...fieldWhere(toPrismaNullableComparableFilter(filter?.stockQuantity), (stockQuantity) => ({ stockQuantity })),
		...fieldWhere(toPrismaComparableFilter(filter?.createdAt), (createdAt) => ({ createdAt })),
		...(query.search !== undefined ? [buildSearchWhere(query.search)] : []),
	];
	return { AND: conditions };
}

/**
 * The list's order: the requested (or default) sort, with `id` as the tie-breaker.
 *
 * @param query - The validated list query.
 * @returns The order and whether it is the default (keyset) order.
 */
export function buildProductListOrder(query: ProductListQuery): ListOrder<Prisma.ProductOrderByWithRelationInput> {
	return buildListOrder(productListQuery.resolveSort(query.sort), {
		columns: PRODUCT_SORT_COLUMNS,
		tieBreaker: (direction) => ({ id: direction }),
	});
}

/** Keyset for the default order (`createdAt desc, id desc`). */
export const PRODUCT_LIST_KEYSET: ListKeyset<ProductRow, Prisma.ProductWhereInput> = defineKeyset({
	position: z.object({ createdAt: z.number().int().nonnegative(), id: z.uuid() }).strict(),
	read: (row: ProductRow) => ({ createdAt: Number(row.createdAt), id: row.id }),
	after: (position): Prisma.ProductWhereInput => ({
		OR: [{ createdAt: { lt: position.createdAt } }, { createdAt: position.createdAt, id: { lt: position.id } }],
	}),
});
