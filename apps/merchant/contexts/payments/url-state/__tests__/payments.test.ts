import { describe, expect, it } from "vitest";

import { PAYMENTS_PAGE_SIZE, PAYMENTS_URL_STATE, toPaymentsQuery } from "../payments";

describe("toPaymentsQuery", () => {
	it("asks for the first page, newest first, by default", () => {
		expect(toPaymentsQuery(PAYMENTS_URL_STATE.defaults)).toMatchObject({ page: 1, limit: PAYMENTS_PAGE_SIZE });
	});

	it("carries the page from the URL", () => {
		expect(toPaymentsQuery({ ...PAYMENTS_URL_STATE.defaults, page: 3 })).toMatchObject({ page: 3 });
	});

	it("carries the keyset cursor of the default order", () => {
		expect(toPaymentsQuery(PAYMENTS_URL_STATE.parse({ page: "2", cursor: "abc" }))).toEqual({ page: 2, limit: PAYMENTS_PAGE_SIZE, cursor: "abc" });
	});

	it("sends a chosen order, and drops the cursor that only fits the default one", () => {
		expect(toPaymentsQuery(PAYMENTS_URL_STATE.parse({ page: "2", cursor: "abc", sort: "createdAt" }))).toEqual({ page: 2, limit: PAYMENTS_PAGE_SIZE, sort: "createdAt" });
	});
});
