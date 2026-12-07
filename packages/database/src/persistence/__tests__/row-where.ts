/**
 * A Prisma-like `where` for a table with `createdAt`, `id` and `sku`: enough to exercise the paging code without a
 * generated client (the package has none). The paging code never reads a `where`, so the combinators are named in
 * camelCase here (Prisma's are `AND` / `OR`).
 */
export interface RowWhere {
	readonly allOf?: readonly RowWhere[];
	readonly anyOf?: readonly RowWhere[];
	readonly createdAt?: number | { readonly lt?: number; readonly gt?: number };
	readonly id?: string | { readonly lt?: string; readonly gt?: string };
	readonly sku?: string;
}

/** One `orderBy` fragment for the same table. */
export interface RowOrderBy {
	readonly createdAt?: "asc" | "desc";
	readonly id?: "asc" | "desc";
	readonly name?: "asc" | "desc";
	readonly price?: "asc" | "desc";
}
