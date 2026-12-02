import { type DataValue, DataValueSchema, singleResponse } from "@workspace/shared";
import { afterEach, describe, expect, it, type Mock, vi } from "vitest";
import { z } from "zod";

import { createApiRequestContext, createCaller, createMutationCaller, createQueryCaller, fetchMutationOrThrow, fetchQueryOrThrow } from "../request";
import { apiRouter, defineMutation, defineQuery } from "../router";
import { firstFetchCall, inputUrl, jsonResponse, type FetchImpl } from "../testing";

const META = { correlationId: "corr-1", timestamp: 1_790_812_800_000 };
const context = createApiRequestContext("http://api.test", "web");

const meDef = defineQuery({ method: "GET", path: "/auth/me", input: z.undefined(), response: singleResponse(DataValueSchema) }, { scope: () => ["auth", "me"] });
const renameDef = defineMutation({
	method: "PATCH",
	path: "/rewards/:id",
	input: z.object({ id: z.string(), title: z.string() }).strict(),
	response: singleResponse(DataValueSchema),
});
const noteDef = defineMutation(
	{ method: "POST", path: "/notes", input: z.object({ text: z.string() }).strict(), response: singleResponse(DataValueSchema) },
	{ toBody: (input): string => input.text },
);

/** A fetch that answers every call with a fresh `status` response (a body can be read only once). */
function answer(status: number, body: DataValue): Mock<FetchImpl> {
	return vi.fn<FetchImpl>().mockImplementation((): Promise<Response> => Promise.resolve(jsonResponse(status, body)));
}

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("callers", () => {
	it("binds every leaf of the application's router, nested routers included, to a caller on its contract path", async () => {
		const fetchMock = answer(500, { success: false, message: "down" });
		vi.stubGlobal("fetch", fetchMock);
		const caller = createCaller(apiRouter, context);

		await caller.auth.profile.fetch(undefined);
		await caller.tenants.updateOwnMembership.fetch({ tenantSlug: "brew-bean-kl", displayName: null });

		expect(fetchMock.mock.calls.map(([input]): string => inputUrl(input))).toEqual([
			expect.stringContaining(apiRouter.auth.profile.path),
			expect.stringContaining("/tenants/brew-bean-kl/"),
		]);
	});

	it("gives a query caller fetch (a result) and fetchOrThrow (the data)", async () => {
		vi.stubGlobal("fetch", answer(200, { success: true, data: 1, meta: META }));
		const caller = createQueryCaller(context, meDef);

		expect(await caller.fetch(undefined)).toMatchObject({ kind: "success", ok: true });
		expect(await caller.fetchOrThrow(undefined)).toMatchObject({ data: 1 });
	});

	it("gives a mutation caller mutate, fetch and fetchOrThrow", async () => {
		vi.stubGlobal("fetch", answer(200, { success: true, data: "renamed", meta: META }));
		const caller = createMutationCaller(context, renameDef);

		expect(await caller.fetch({ id: "r1", title: "x" })).toMatchObject({ ok: true });
		expect(await caller.fetchOrThrow({ id: "r1", title: "x" })).toMatchObject({ data: "renamed" });
		expect(await caller.mutate({ id: "r1", title: "x" })).toMatchObject({ data: "renamed" });
	});
});

describe("mutation bodies", () => {
	it("sends the input as JSON (path parameters taken out)", async () => {
		const fetchMock = answer(200, { success: true, data: null, meta: META });
		vi.stubGlobal("fetch", fetchMock);

		await fetchMutationOrThrow(context, renameDef, { id: "r1", title: "Free latte" });

		const { init } = firstFetchCall(fetchMock);
		expect(init.body).toBe(JSON.stringify({ title: "Free latte" }));
		expect(new Headers(init.headers).get("content-type")).toBe("application/json");
	});

	it("sends a body the definition builds itself, a bare string as it is", async () => {
		const fetchMock = answer(200, { success: true, data: null, meta: META });
		vi.stubGlobal("fetch", fetchMock);

		await fetchMutationOrThrow(context, noteDef, { text: "already serialized" });

		expect(firstFetchCall(fetchMock).init.body).toBe("already serialized");
	});
});

describe("…OrThrow", () => {
	it("throws the transport's own Error when the network failed", async () => {
		const failure = new TypeError("Failed to fetch");
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockRejectedValue(failure));

		await expect(fetchQueryOrThrow(context, meDef, undefined)).rejects.toBe(failure);
	});

	it("throws the API's message for an error answer", async () => {
		vi.stubGlobal("fetch", answer(422, { success: false, message: "Title is required", statusCode: 422 }));

		await expect(fetchMutationOrThrow(context, renameDef, { id: "r1", title: "" })).rejects.toThrow(/Title is required|Request failed \(422\)/u);
	});

	it("throws a plain status message when the failure says nothing", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockRejectedValue(""));

		await expect(fetchQueryOrThrow(context, meDef, undefined)).rejects.toThrow("Request failed (0)");
	});

	it("throws a rejected string's text", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockRejectedValue("socket hang up"));

		await expect(fetchQueryOrThrow(context, meDef, undefined)).rejects.toThrow("socket hang up");
	});
});
