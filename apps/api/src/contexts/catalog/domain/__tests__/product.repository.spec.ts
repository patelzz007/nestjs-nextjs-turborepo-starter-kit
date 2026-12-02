import { describe, expect, it } from "vitest";

import { toBulkDeleteResult, toCatalogPage } from "../repositories/product.repository";

describe("catalog result helpers", () => {
	it("pages a list with the query's limit and the list's position", () => {
		const page = toCatalogPage({ items: ["a", "b"], total: 5, page: 2, totalPages: 3, nextCursor: "c", hasNext: true, hasPrevious: true }, { page: 2, limit: 2 });

		expect(page).toMatchObject({ items: ["a", "b"], limit: 2, total: 5, page: 2, totalPages: 3, nextCursor: "c", hasNext: true, hasPrevious: true });
	});

	it("reports how many rows a bulk delete removed", () => {
		expect(toBulkDeleteResult(4)).toStrictEqual({ deletedCount: 4 });
	});
});
