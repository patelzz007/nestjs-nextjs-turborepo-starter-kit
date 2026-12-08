// ============================================
// catalog/infrastructure/persistence/sample-category.prisma.ts — sample category rows ↔ the API contract
// ============================================
// Pure functions only: how a `SampleCategory` row maps to the shared contract, how create / update input maps to
// Prisma data, and the list whitelist (filters, search, sort columns, keyset). The service runs the queries; these
// functions keep the column knowledge in one place (Single Responsibility) and are unit-tested without a database.

import type { Prisma } from "@prisma/client";
import { z } from "zod";

import {
	sampleCategoryListQuery,
	type CreateSampleCategoryInput,
	type SampleCategory,
	type SampleCategoryListQuery,
	type SampleCategoryListSortField,
	type UpdateSampleCategoryInput,
} from "@workspace/shared";

import {
	buildListOrder,
	defineKeyset,
	fieldWhere,
	toPrismaComparableFilter,
	toPrismaNullableBooleanFilter,
	type ListKeyset,
	type ListOrder,
	type SortColumns,
} from "@kit/database";

/** A full `SampleCategory` row as Prisma returns it. */
export type SampleCategoryRow = Prisma.SampleCategoryGetPayload<Prisma.SampleCategoryDefaultArgs>;

/**
 * The API's `SampleCategory` for a row: epoch-ms numbers for the BigInt timestamps, defaults for the nullable flags.
 *
 * Where: every read and write of the sample-category service. Principle: a pure mapper (no I/O).
 *
 * @param row - The database row.
 * @returns The contract shape the controllers return.
 */
export function toSampleCategory(row: SampleCategoryRow): SampleCategory {
	return {
		id: row.id,
		description: row.description,
		isActive: row.isActive ?? true,
		name: row.name,
		slug: row.slug,
		sortOrder: row.sortOrder ?? 0,
		version: row.version,
		deletedAt: row.deletedAt === null ? null : Number(row.deletedAt),
		createdAt: Number(row.createdAt),
		updatedAt: Number(row.updatedAt),
	};
}

/**
 * Create data for one category. Optional fields the caller did not send are omitted (never `undefined`), so
 * Prisma applies the column default; an explicit `null` description is stored as `null`.
 *
 * @param input - The validated create body.
 * @returns Prisma's create data.
 */
export function toSampleCategoryCreateData(input: CreateSampleCategoryInput): Prisma.SampleCategoryCreateInput {
	return {
		name: input.name,
		slug: input.slug,
		...(input.description === undefined ? {} : { description: input.description }),
		...(input.isActive === undefined ? {} : { isActive: input.isActive }),
		...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
	};
}

/**
 * Update data for one category: only the fields sent. `version` is the optimistic-lock token, so it goes into the
 * update's `where` (see the service), never into its data.
 *
 * @param input - The validated update body.
 * @returns Prisma's update data (without the version bump and timestamp, which the service adds).
 */
export function toSampleCategoryUpdateData(input: UpdateSampleCategoryInput): Prisma.SampleCategoryUpdateManyMutationInput {
	return {
		...(input.name === undefined ? {} : { name: input.name }),
		...(input.slug === undefined ? {} : { slug: input.slug }),
		...(input.description === undefined ? {} : { description: input.description }),
		...(input.isActive === undefined ? {} : { isActive: input.isActive }),
		...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
	};
}

// ── List query → Prisma (explicit field → column mapping; see docs/technical/api/list-queries.md) ──

/** Every whitelisted sort field mapped to its column. */
export const SAMPLE_CATEGORY_SORT_COLUMNS: SortColumns<SampleCategoryListSortField, Prisma.SampleCategoryOrderByWithRelationInput> = {
	name: (direction) => ({ name: direction }),
	slug: (direction) => ({ slug: direction }),
	sortOrder: (direction) => ({ sortOrder: direction }),
	createdAt: (direction) => ({ createdAt: direction }),
};

/**
 * The list's `where`: live rows only, the whitelisted filters, and the search over name and slug.
 *
 * @param query - The validated list query.
 * @returns One `AND` of every condition.
 */
export function buildSampleCategoryListWhere(query: SampleCategoryListQuery): Prisma.SampleCategoryWhereInput {
	const filter = query.filter;
	const conditions: Prisma.SampleCategoryWhereInput[] = [
		{ deletedAt: null },
		...fieldWhere(toPrismaNullableBooleanFilter(filter?.isActive), (isActive) => ({ isActive })),
		...fieldWhere(toPrismaComparableFilter(filter?.createdAt), (createdAt) => ({ createdAt })),
		...(query.search !== undefined
			? [
					{
						OR: [{ name: { contains: query.search, mode: "insensitive" } }, { slug: { contains: query.search, mode: "insensitive" } }],
					} satisfies Prisma.SampleCategoryWhereInput,
				]
			: []),
	];
	return { AND: conditions };
}

/**
 * The list's order: the requested (or default) sort, with `id` as the tie-breaker.
 *
 * @param query - The validated list query.
 * @returns The order and whether it is the default (keyset) order.
 */
export function buildSampleCategoryListOrder(query: SampleCategoryListQuery): ListOrder<Prisma.SampleCategoryOrderByWithRelationInput> {
	return buildListOrder(sampleCategoryListQuery.resolveSort(query.sort), {
		columns: SAMPLE_CATEGORY_SORT_COLUMNS,
		tieBreaker: (direction) => ({ id: direction }),
	});
}

/** Keyset for the default order (`createdAt desc, id desc`). */
export const SAMPLE_CATEGORY_LIST_KEYSET: ListKeyset<SampleCategoryRow, Prisma.SampleCategoryWhereInput> = defineKeyset({
	position: z.object({ createdAt: z.number().int().nonnegative(), id: z.uuid() }).strict(),
	read: (row: SampleCategoryRow) => ({ createdAt: Number(row.createdAt), id: row.id }),
	after: (position): Prisma.SampleCategoryWhereInput => ({
		OR: [{ createdAt: { lt: position.createdAt } }, { createdAt: position.createdAt, id: { lt: position.id } }],
	}),
});
