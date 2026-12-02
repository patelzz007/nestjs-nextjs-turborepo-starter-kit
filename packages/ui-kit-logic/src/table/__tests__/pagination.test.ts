import { describe, expect, it } from "vitest";

import { isClientPagination, isServerPagination, type DataTablePagination } from "../pagination";

interface Row {
	readonly id: string;
}

const SERVER: DataTablePagination<Row> = { mode: "server", totalCount: 40, pageIndex: 0, pageSize: 20, onPageChange: () => undefined, getRowId: (row) => row.id };
const CLIENT: DataTablePagination<Row> = { mode: "client", defaultPageSize: 10 };

describe("pagination modes", () => {
	it("tells a server-paged table from a client-paged one, a table without a config paging itself", () => {
		expect([isServerPagination(SERVER), isServerPagination(CLIENT), isServerPagination<Row>(undefined)]).toEqual([true, false, false]);
		expect([isClientPagination(SERVER), isClientPagination(CLIENT), isClientPagination<Row>(undefined)]).toEqual([false, true, true]);
	});
});
