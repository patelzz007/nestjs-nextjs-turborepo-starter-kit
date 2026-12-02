// @vitest-environment jsdom
// An admin table's server source kept in the URL: each kind of query change writes only its own part of the state.
import { renderHook } from "@testing-library/react";
import type { DataTableQuery } from "@workspace/ui/components/data-table";
import { describe, expect, it, vi } from "vitest";

import { useUrlListPaging } from "../use-url-list-paging";

interface Row {
	readonly id: string;
}

type Field = "email" | "fullName";

function setUp(withFilterHandlers = true): {
	readonly update: ReturnType<typeof vi.fn>;
	readonly onFilterChange: ReturnType<typeof vi.fn>;
	readonly onClearFilters: ReturnType<typeof vi.fn>;
	readonly change: (next: Partial<DataTableQuery>, kind: Parameters<ReturnType<typeof useUrlListPaging<Row, Field>>["source"]["onQueryChange"]>[1]) => void;
	readonly query: DataTableQuery;
} {
	const update = vi.fn();
	const onFilterChange = vi.fn();
	const onClearFilters = vi.fn();
	const { result } = renderHook(() =>
		useUrlListPaging<Row, Field>({
			state: { page: 2, limit: 20, cursor: undefined, sort: undefined },
			update,
			sortSpec: { sortable: ["email", "fullName"], defaultSort: [{ field: "email", direction: "asc" }] },
			totalCount: 100,
			nextCursor: null,
			filters: { status: "active", role: "all", plan: "" },
			...(withFilterHandlers ? { onFilterChange, onClearFilters } : {}),
			getRowId: (row: Row): string => row.id,
		}),
	);
	const { source } = result.current;
	return {
		update,
		onFilterChange,
		onClearFilters,
		query: source.query,
		change: (next, kind): void => {
			source.onQueryChange({ ...source.query, ...next }, kind);
		},
	};
}

describe("useUrlListPaging", () => {
	it("hands the table only the filters that are set", () => {
		expect(setUp().query.filters).toEqual({ status: "active" });
	});

	it("goes back to page 1 at the new page size", () => {
		const { update, change } = setUp();

		change({ pageSize: 50 }, { kind: "page-size" });

		expect(update).toHaveBeenCalledWith({ limit: 50, page: 1, cursor: undefined });
	});

	it("hands a filter change to the table, and a cleared one as null", () => {
		const { onFilterChange, change } = setUp();

		change({}, { kind: "filter", column: "status", value: "blocked" });
		change({}, { kind: "filter", column: "status", value: null });

		expect(onFilterChange.mock.calls).toEqual([
			["status", "blocked"],
			["status", null],
		]);
	});

	it("clears every filter on request, and leaves the search box to the table's toolbar", () => {
		const { update, onClearFilters, change } = setUp();

		change({}, { kind: "clear-filters" });
		change({ search: "ada" }, { kind: "search" });

		expect(onClearFilters).toHaveBeenCalledTimes(1);
		expect(update).not.toHaveBeenCalled();
	});

	it("does nothing for filter changes a table without filters does not handle", () => {
		const { update, change } = setUp(false);

		change({}, { kind: "filter", column: "status", value: "blocked" });
		change({}, { kind: "clear-filters" });

		expect(update).not.toHaveBeenCalled();
	});
});
