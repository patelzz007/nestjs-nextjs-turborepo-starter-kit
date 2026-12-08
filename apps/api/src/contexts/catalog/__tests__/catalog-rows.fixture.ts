// Catalog rows as Prisma returns them, shared by the catalog's specs.

import { Prisma } from "@prisma/client";

import type { ProductRow } from "../infrastructure/persistence/product.prisma";
import type { SampleCategoryRow } from "../infrastructure/persistence/sample-category.prisma";

export const PRODUCT_ID = "0b6f8f5e-6d3b-4a59-9d55-4c3b1f2a7e10";
export const CATEGORY_ID = "5f2d1c4b-8a7e-4b6f-9c3d-2e1f0a9b8c7d";
export const ROW_CREATED_AT = 1_800_000_000_000;
export const ROW_DELETED_AT = 1_800_000_060_000;

/** A product row with every optional column empty, as Prisma reads a minimal insert. */
export const BARE_PRODUCT: ProductRow = {
	id: PRODUCT_ID,
	brand: null,
	categoryId: CATEGORY_ID,
	compareAtPrice: null,
	description: null,
	imageUrl: null,
	isActive: null,
	isFeatured: null,
	name: "Mug",
	price: new Prisma.Decimal("12.50"),
	shortDescription: null,
	sku: "MUG-1",
	slug: "mug",
	stockQuantity: null,
	weightGrams: null,
	version: 1,
	isDeleted: false,
	deletedAt: null,
	createdAt: BigInt(ROW_CREATED_AT),
	updatedAt: BigInt(ROW_CREATED_AT),
	createdBy: null,
	updatedBy: null,
	deletedBy: null,
};

/** A category row with every optional column empty. */
export const BARE_CATEGORY: SampleCategoryRow = {
	id: CATEGORY_ID,
	description: null,
	isActive: null,
	name: "Kitchen",
	slug: "kitchen",
	sortOrder: null,
	version: 1,
	isDeleted: false,
	deletedAt: null,
	createdAt: BigInt(ROW_CREATED_AT),
	updatedAt: BigInt(ROW_CREATED_AT),
	createdBy: null,
	updatedBy: null,
	deletedBy: null,
};
