import { describe, expect, it } from "vitest";

import { BROADCASTS_PAGE_SIZE, BROADCASTS_URL_STATE, toBroadcastsQuery } from "../broadcasts";

describe("toBroadcastsQuery", () => {
	it("asks for the first page, newest first, by default", () => {
		expect(toBroadcastsQuery(BROADCASTS_URL_STATE.defaults)).toEqual({ page: 1, limit: BROADCASTS_PAGE_SIZE });
	});

	it("carries the keyset cursor of the default order", () => {
		expect(toBroadcastsQuery(BROADCASTS_URL_STATE.parse({ page: "2", cursor: "abc" }))).toEqual({ page: 2, limit: BROADCASTS_PAGE_SIZE, cursor: "abc" });
	});

	it("sends a chosen order, and drops the cursor that only fits the default one", () => {
		expect(toBroadcastsQuery(BROADCASTS_URL_STATE.parse({ page: "2", cursor: "abc", sort: "createdAt" }))).toEqual({
			page: 2,
			limit: BROADCASTS_PAGE_SIZE,
			sort: "createdAt",
		});
	});
});
