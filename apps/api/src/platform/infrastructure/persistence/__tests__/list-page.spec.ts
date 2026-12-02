import type { Prisma } from "@prisma/client";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";

import { fetchListPage, fetchOffsetListPage, fetchSegmentedPage, keysetPagePosition, mapListResult, toPaginatedServiceResult, type ListPageSpec } from "../list-page";
import { timestampIdKeyset } from "../list-query/keyset-cursor";
import { CursorPaginationUnsupportedError, InvalidListCursorError } from "../persistence.errors";

interface Row {
	readonly id: string;
	readonly createdAt: number;
}

/** A real Prisma `where` type, so the spec exercises the shapes repositories actually pass. */
type Where = Prisma.ProductWhereInput;
type OrderBy = Prisma.ProductOrderByWithRelationInput;

const EPOCH = 1_790_812_800_000;
const PAGE_SIZE = 2;
const TOTAL_ROWS = 5;

const ROWS: readonly Row[] = [
	{ id: "row-3", createdAt: EPOCH },
	{ id: "row-2", createdAt: EPOCH },
	{ id: "row-1", createdAt: EPOCH - 1 },
];

const KEYSET = timestampIdKeyset<Row, Where>(
	(row: Row) => ({ at: row.createdAt, id: row.id }),
	({ at, id }): Where => ({ OR: [{ createdAt: { lt: at } }, { createdAt: at, id: { lt: id } }] }),
);

function buildSpec(overrides: Partial<ListPageSpec<Where, OrderBy, Row>> = {}): ListPageSpec<Where, OrderBy, Row> & {
	readonly findMany: ReturnType<typeof vi.fn<ListPageSpec<Where, OrderBy, Row>["findMany"]>>;
} {
	const findMany = vi.fn<ListPageSpec<Where, OrderBy, Row>["findMany"]>((args) => Promise.resolve(ROWS.slice(0, args.take)));
	return {
		where: { sku: "t-1" },
		order: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], isDefault: true },
		keyset: KEYSET,
		and: (left: Where, right: Where): Where => ({ AND: [left, right] }),
		count: () => Promise.resolve(TOTAL_ROWS),
		...overrides,
		findMany,
	};
}

describe("fetchListPage", () => {
	it("offset mode: skips (page - 1) * limit rows in the requested order and hands out a continuation cursor", async () => {
		const spec = buildSpec();
		const result = await fetchListPage({ page: 2, limit: PAGE_SIZE }, spec);
		expect(spec.findMany).toHaveBeenCalledWith({ where: { sku: "t-1" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: PAGE_SIZE, take: PAGE_SIZE });
		expect(result).toEqual(expect.objectContaining({ total: TOTAL_ROWS, page: 2, totalPages: 3, hasNext: true, hasPrevious: true }));
		expect(result.nextCursor).toBe(KEYSET.encode({ id: "row-2", createdAt: EPOCH }));
	});

	it("offset mode with a custom sort never hands out a cursor", async () => {
		const spec = buildSpec({ order: { orderBy: [{ id: "asc" }], isDefault: false } });
		const result = await fetchListPage({ page: 1, limit: PAGE_SIZE }, spec);
		expect(result.nextCursor).toBeNull();
		expect(result.hasNext).toBe(true);
	});

	it("keyset mode: reads limit + 1 rows strictly after the cursor position", async () => {
		const spec = buildSpec();
		const cursor = KEYSET.encode({ id: "row-4", createdAt: EPOCH });
		const result = await fetchListPage({ page: 1, limit: PAGE_SIZE, cursor }, spec);
		expect(spec.findMany).toHaveBeenCalledWith({
			where: { AND: [{ sku: "t-1" }, { OR: [{ createdAt: { lt: EPOCH } }, { createdAt: EPOCH, id: { lt: "row-4" } }] }] },
			orderBy: [{ createdAt: "desc" }, { id: "desc" }],
			take: PAGE_SIZE + 1,
		});
		expect(result.items).toEqual(ROWS.slice(0, PAGE_SIZE));
		expect(result.hasNext).toBe(true);
		expect(result.nextCursor).toBe(KEYSET.encode({ id: "row-2", createdAt: EPOCH }));
	});

	it("keyset mode derives page and hasPrevious from the rows before the cursor instead of faking them", async () => {
		// 5 rows match; 3 lie after the cursor → 2 precede it → this slice starts on page 2.
		const rowsAfterCursor = 3;
		const count = vi.fn<ListPageSpec<Where, OrderBy, Row>["count"]>((where: Where) => Promise.resolve(where.AND === undefined ? TOTAL_ROWS : rowsAfterCursor));
		const spec = buildSpec({ count });
		const result = await fetchListPage({ page: 1, limit: PAGE_SIZE, cursor: KEYSET.encode({ id: "row-4", createdAt: EPOCH }) }, spec);
		expect(result).toEqual(expect.objectContaining({ total: TOTAL_ROWS, page: 2, totalPages: 3, hasPrevious: true }));
		expect(count).toHaveBeenCalledTimes(2);
	});

	it("keyset mode reports no previous page when nothing precedes the cursor", async () => {
		const spec = buildSpec({ count: () => Promise.resolve(TOTAL_ROWS) });
		const result = await fetchListPage({ page: 1, limit: PAGE_SIZE, cursor: KEYSET.encode({ id: "row-9", createdAt: EPOCH + 1 }) }, spec);
		expect(result).toEqual(expect.objectContaining({ page: 1, hasPrevious: false }));
	});

	it("keyset mode reports the last page without a cursor", async () => {
		const spec = buildSpec();
		const result = await fetchListPage({ page: 1, limit: ROWS.length, cursor: KEYSET.encode({ id: "row-9", createdAt: EPOCH }) }, spec);
		expect(result.hasNext).toBe(false);
		expect(result.nextCursor).toBeNull();
	});

	it("rejects a malformed cursor, a cursor with a custom sort, and a cursor on an offset-only resource", async () => {
		await expect(fetchListPage({ page: 1, limit: PAGE_SIZE, cursor: "garbage" }, buildSpec())).rejects.toBeInstanceOf(InvalidListCursorError);
		await expect(fetchListPage({ page: 1, limit: PAGE_SIZE, cursor: Buffer.from("{not json", "utf-8").toString("base64url") }, buildSpec())).rejects.toBeInstanceOf(
			InvalidListCursorError,
		);
		await expect(
			fetchListPage(
				{ page: 1, limit: PAGE_SIZE, cursor: KEYSET.encode(ROWS[LIST_SLOT_INDEX.first] ?? { id: "x", createdAt: EPOCH }) },
				buildSpec({ order: { orderBy: [], isDefault: false } }),
			),
		).rejects.toBeInstanceOf(InvalidListCursorError);
		await expect(fetchListPage({ page: 1, limit: PAGE_SIZE, cursor: "abc" }, buildSpec({ keyset: undefined }))).rejects.toBeInstanceOf(CursorPaginationUnsupportedError);
	});
});

describe("fetchOffsetListPage", () => {
	it("reads an offset page of a list without a keyset, handing out no cursor", async () => {
		const { where, order, count, findMany } = buildSpec();
		const spec = { where, order, count, findMany };

		const result = await fetchOffsetListPage({ page: 1, limit: PAGE_SIZE }, spec);

		expect(result).toMatchObject({ total: TOTAL_ROWS, page: 1, hasNext: true, nextCursor: null });
		expect(spec.findMany).toHaveBeenCalledWith({ where: { sku: "t-1" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: 0, take: PAGE_SIZE });
	});

	it("refuses a cursor", async () => {
		await expect(fetchOffsetListPage({ page: 1, limit: PAGE_SIZE, cursor: "abc" }, buildSpec())).rejects.toBeInstanceOf(CursorPaginationUnsupportedError);
	});
});

describe("fetchSegmentedPage", () => {
	/** Three rows in the first group, two in the second — each read in the list order. */
	const FIRST_GROUP: readonly Row[] = [
		{ id: "a-3", createdAt: EPOCH },
		{ id: "a-2", createdAt: EPOCH },
		{ id: "a-1", createdAt: EPOCH },
	];
	const SECOND_GROUP: readonly Row[] = [
		{ id: "b-2", createdAt: EPOCH },
		{ id: "b-1", createdAt: EPOCH },
	];
	const FIRST: Where = { sku: "a" };
	const SECOND: Where = { sku: "b" };
	const LIST_WHERE: Where = { sku: "t-1" };

	/** The group a segmented `where` (`{ AND: [list where, segment] }`) narrows to. */
	function groupOf(where: Where): readonly Row[] {
		return JSON.stringify(where) === JSON.stringify({ AND: [LIST_WHERE, FIRST] }) ? FIRST_GROUP : SECOND_GROUP;
	}

	function segmentedSpec(): ListPageSpec<Where, OrderBy, Row> & { readonly findMany: ReturnType<typeof vi.fn<ListPageSpec<Where, OrderBy, Row>["findMany"]>> } {
		return {
			...buildSpec({ count: (where: Where) => Promise.resolve(groupOf(where).length) }),
			findMany: vi.fn<ListPageSpec<Where, OrderBy, Row>["findMany"]>((args) => {
				const start = args.skip ?? 0;
				return Promise.resolve(groupOf(args.where).slice(start, start + args.take));
			}),
		};
	}

	const ids = (rows: readonly Row[]): string[] => rows.map((row: Row): string => row.id);

	it("lists every row of the first group before the second, across pages", async () => {
		const spec = segmentedSpec();
		const first = await fetchSegmentedPage({ page: 1, limit: PAGE_SIZE }, spec, [FIRST, SECOND]);
		const second = await fetchSegmentedPage({ page: 2, limit: PAGE_SIZE }, spec, [FIRST, SECOND]);
		const third = await fetchSegmentedPage({ page: 3, limit: PAGE_SIZE }, spec, [FIRST, SECOND]);
		expect([ids(first.items), ids(second.items), ids(third.items)]).toEqual([["a-3", "a-2"], ["a-1", "b-2"], ["b-1"]]);
		expect(second).toEqual(expect.objectContaining({ total: TOTAL_ROWS, page: 2, totalPages: 3, hasNext: true, hasPrevious: true, nextCursor: null }));
		expect(third).toEqual(expect.objectContaining({ hasNext: false }));
	});

	it("reads only the groups the page touches, skipping into the later group", async () => {
		const spec = segmentedSpec();
		await fetchSegmentedPage({ page: 3, limit: PAGE_SIZE }, spec, [FIRST, SECOND]);
		expect(spec.findMany).toHaveBeenCalledTimes(1);
		expect(spec.findMany).toHaveBeenCalledWith({ where: { AND: [LIST_WHERE, SECOND] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: 1, take: PAGE_SIZE });
	});

	it("is an empty first page with no groups", async () => {
		const result = await fetchSegmentedPage({ page: 1, limit: PAGE_SIZE }, segmentedSpec(), []);
		expect(result).toEqual(expect.objectContaining({ items: [], total: 0, page: 1, totalPages: 1, hasNext: false }));
	});

	it("refuses a cursor: it cannot say which group it is in", async () => {
		await expect(fetchSegmentedPage({ page: 1, limit: PAGE_SIZE, cursor: "abc" }, segmentedSpec(), [FIRST, SECOND])).rejects.toBeInstanceOf(CursorPaginationUnsupportedError);
	});
});

describe("keysetPagePosition", () => {
	it("places the slice on the offset page holding its first row", () => {
		expect(keysetPagePosition(10, 10, 3)).toEqual({ page: 1, totalPages: 4, hasPrevious: false });
		expect(keysetPagePosition(10, 7, 3)).toEqual({ page: 2, totalPages: 4, hasPrevious: true });
		expect(keysetPagePosition(10, 1, 3)).toEqual({ page: 4, totalPages: 4, hasPrevious: true });
	});

	it("stays inside the contract's bounds when the two counts race with a write", () => {
		expect(keysetPagePosition(4, 0, 2)).toEqual({ page: 2, totalPages: 2, hasPrevious: true });
		expect(keysetPagePosition(4, 6, 2)).toEqual({ page: 1, totalPages: 2, hasPrevious: false });
		expect(keysetPagePosition(0, 0, 2)).toEqual({ page: 1, totalPages: 1, hasPrevious: false });
	});
});

describe("list result helpers", () => {
	it("maps items and adds the page size for the response interceptor", () => {
		const mapped = mapListResult({ items: ROWS, total: 3, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false }, (row: Row): string => row.id);
		expect(toPaginatedServiceResult(mapped, { limit: PAGE_SIZE })).toEqual({
			items: ["row-3", "row-2", "row-1"],
			limit: PAGE_SIZE,
			total: 3,
			page: 1,
			totalPages: 1,
			nextCursor: null,
			hasNext: false,
			hasPrevious: false,
		});
	});
});

describe("fetchListPage with a count cap (enhancement 2.3)", () => {
	/** A count that honours `atMost` like a `LIMIT` subquery would, and records what it was asked. */
	function cappedCount(actualRows: number, asked: (number | undefined)[]): ListPageSpec<Where, OrderBy, Row>["count"] {
		return (_where, atMost): Promise<number> => {
			asked.push(atMost);
			return Promise.resolve(atMost === undefined ? actualRows : Math.min(actualRows, atMost));
		};
	}

	it("asks for one row past the cap, and reports an exact total under it", async () => {
		const asked: (number | undefined)[] = [];
		const result = await fetchListPage({ page: 1, limit: PAGE_SIZE }, buildSpec({ countCap: 10, count: cappedCount(TOTAL_ROWS, asked) }));
		expect(asked).toEqual([11]);
		expect(result.total).toBe(TOTAL_ROWS);
		expect(result.totalIsCapped).toBeUndefined();
	});

	it("stops at the cap, flags it, and still offers a next page past the last counted one", async () => {
		const result = await fetchListPage({ page: 2, limit: PAGE_SIZE }, buildSpec({ countCap: 4, count: cappedCount(1_000_000, []) }));
		expect(result).toEqual(expect.objectContaining({ total: 4, totalPages: 2, page: 2, hasNext: true, totalIsCapped: true }));
		expect(result.nextCursor).not.toBeNull();
	});

	it("keyset pages past a capped total say there is a previous page and keep the flag", async () => {
		const cursor = KEYSET.encode({ id: "row-4", createdAt: EPOCH });
		const result = await fetchListPage({ page: 1, limit: PAGE_SIZE, cursor }, buildSpec({ countCap: 4, count: cappedCount(1_000_000, []) }));
		expect(result).toEqual(expect.objectContaining({ total: 4, hasPrevious: true, totalIsCapped: true }));
	});

	it("carries the flag into the service result, and leaves it out for exact totals", () => {
		const base = { items: [], total: 4, page: 1, totalPages: 2, nextCursor: null, hasNext: true, hasPrevious: false };
		expect(toPaginatedServiceResult({ ...base, totalIsCapped: true }, { limit: PAGE_SIZE }).totalIsCapped).toBe(true);
		expect("totalIsCapped" in toPaginatedServiceResult(base, { limit: PAGE_SIZE })).toBe(false);
	});
});
