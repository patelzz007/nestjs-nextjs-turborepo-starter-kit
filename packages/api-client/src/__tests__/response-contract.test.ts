import { ApiResponseContractError } from "@kit/api-client";
import { paginatedResponse, singleResponse } from "@workspace/shared";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import { jsonResponse, type FetchImpl } from "../testing";
import { SessionRefreshUnavailableError } from "../errors";
import { NO_HTTP_RESPONSE_STATUS, REQUEST_ABORTED_ERROR } from "../http";
import { createApiRequestContext, fetchMutation, fetchQuery } from "../request";
import { defineMutation, defineQuery } from "../router";

// The parser itself (`parseResponseText` / `parseResponseContract`) is `@kit/api-client`'s and tested there; this
// suite proves the product's fetch layer runs every response through it.

const BASE_URL = "http://api.test";
const META = { correlationId: "corr-7", timestamp: 1_790_812_800_000 };

const ItemSchema = z.object({ id: z.string(), price: z.number() });
const itemResponse = singleResponse(ItemSchema);

const itemDef = defineQuery(
	{ method: "GET", path: "/items/:id", input: z.object({ id: z.string() }), response: itemResponse },
	{ scope: ({ id }: { readonly id: string }) => ["items", id] },
);
const itemListDef = defineQuery({ method: "GET", path: "/items", input: z.undefined(), response: paginatedResponse(ItemSchema) }, { scope: () => ["items"] });
const createDef = defineMutation({ method: "POST", path: "/items", input: z.object({ price: z.number() }), response: itemResponse });

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("the fetch layer validates every response with its contract", () => {
	const context = createApiRequestContext(BASE_URL, "web");

	it("returns the parsed single envelope on a matching body", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockResolvedValue(jsonResponse(200, { success: true, data: { id: "a", price: 3 }, meta: META })));

		const result = await fetchQuery(context, itemDef, { id: "a" });

		expect(result).toEqual({ kind: "success", ok: true, status: 200, data: { success: true, data: { id: "a", price: 3 }, meta: META } });
	});

	it("parses the paginated envelope, including the pagination meta", async () => {
		const meta = { ...META, limit: 20, total: 1, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false };
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockResolvedValue(jsonResponse(200, { success: true, data: [{ id: "a", price: 3 }], meta })));

		const result = await fetchQuery(context, itemListDef, undefined);

		expect(result.ok && result.data.meta).toEqual(meta);
	});

	it("turns a contract mismatch into a typed failure carrying the real HTTP status", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockResolvedValue(jsonResponse(201, { success: true, data: { id: "a" }, meta: META })));

		const result = await fetchMutation(context, createDef, { price: 3 });

		expect(result.kind).toBe("contract");
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.status).toBe(201);
			expect(result.error).toBeInstanceOf(ApiResponseContractError);
			const issues = result.error instanceof ApiResponseContractError ? result.error.issues : [];
			expect(issues.map((issue) => issue.path)).toEqual(["data.price"]);
			expect(issues.every((issue) => issue.message.length > 0)).toBe(true);
		}
	});

	it("rejects a paginated body that lacks the pagination meta", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockResolvedValue(jsonResponse(200, { success: true, data: [], meta: META })));

		const result = await fetchQuery(context, itemListDef, undefined);

		expect(!result.ok && result.error instanceof ApiResponseContractError).toBe(true);
	});
});

describe("the kind of every transport outcome", () => {
	const context = createApiRequestContext(BASE_URL, "web");

	it("is httpError when the API answers a non-2xx status", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockResolvedValue(jsonResponse(404, { success: false, error: { code: "NOT_FOUND", message: "No item" }, meta: META })));

		const result = await fetchQuery(context, itemDef, { id: "a" });

		expect(result).toMatchObject({ kind: "httpError", ok: false, status: 404, data: null });
	});

	it("is network when there is no HTTP answer at all", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockRejectedValue(new TypeError("fetch failed")));

		const result = await fetchQuery(context, itemDef, { id: "a" });

		expect(result).toMatchObject({ kind: "network", ok: false, status: NO_HTTP_RESPONSE_STATUS, data: null });
	});

	it("is aborted when the caller's signal fired", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockRejectedValue(new DOMException("The operation was aborted.", "AbortError")));

		const result = await fetchQuery(context, itemDef, { id: "a" });

		expect(result).toEqual({ kind: "aborted", ok: false, status: NO_HTTP_RESPONSE_STATUS, data: null, error: REQUEST_ABORTED_ERROR });
	});

	it("narrows `error` per kind, so a switch needs no guessing", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockResolvedValue(jsonResponse(200, { success: true, data: { id: "a", price: 3 }, meta: META })));

		const result = await fetchQuery(context, itemDef, { id: "a" });

		switch (result.kind) {
			case "success":
				expectTypeOf(result.data.data).toEqualTypeOf<{ id: string; price: number }>();
				expect(result.data.data.price).toBe(3);
				break;
			case "aborted":
				expectTypeOf(result.error).toEqualTypeOf<"aborted">();
				break;
			case "sessionUnavailable":
				expectTypeOf(result.error).toEqualTypeOf<SessionRefreshUnavailableError>();
				break;
			default:
				expect.unreachable(`unexpected ${result.kind}`);
		}
	});
});
