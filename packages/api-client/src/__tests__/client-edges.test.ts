// The client's quieter paths. A config that is not an object at all (a JavaScript caller) is reported at "root". A 426
// without a status still reads as 426. A plain Error or a non-429 ApiError names no wait. A body without a JSON content
// type is never read. An inherited key is not a route. A mutation's `toQuery`
// keys join a path that already has a query string with `&`.
import { DataValueSchema, singleResponse } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createApiClientContext, InvalidApiClientConfigError } from "../config";
import { ApiError, HTTP_UPGRADE_REQUIRED_STATUS, UpgradeRequiredError } from "../errors";
import { rateLimitRetryAfterSeconds } from "../rate-limit";
import { createApiRequestContext, fetchMutation } from "../request";
import { defineMutation, eachRouterEntry, resolveRequest } from "../router";
import { type FetchImpl } from "../testing";

const CONTEXT = createApiRequestContext("http://api.test", "web");
const pingDef = defineMutation({ method: "POST", path: "/ping", input: z.object({}).strict(), response: singleResponse(DataValueSchema) });

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("client edges", () => {
	it("reports a config that is not an object at the root", () => {
		let caught: Error | undefined;
		try {
			Reflect.apply(createApiClientContext, undefined, [null]);
		} catch (error) {
			caught = error instanceof Error ? error : undefined;
		}
		expect(caught).toBeInstanceOf(InvalidApiClientConfigError);
		expect(caught?.message).toContain("root: ");
	});

	it("keeps 426 for an upgrade error whose ApiError had no status", () => {
		expect(UpgradeRequiredError.fromApiError(new ApiError({ message: "Update the app", error: "UPGRADE_REQUIRED" })).statusCode).toBe(HTTP_UPGRADE_REQUIRED_STATUS);
	});

	it("names no wait for an error that is not a rate limit", () => {
		expect(rateLimitRetryAfterSeconds(new Error("boom"))).toBeNull();
		expect(rateLimitRetryAfterSeconds(new ApiError({ message: "Not found", error: "NOT_FOUND", statusCode: 404 }))).toBeNull();
	});

	it("never reads a body that does not say it is JSON, so an envelope sent without a content type breaks the contract", async () => {
		const envelope = JSON.stringify({ success: true, data: null, meta: { correlationId: "c", timestamp: 1 } });
		vi.stubGlobal(
			"fetch",
			vi.fn<FetchImpl>(() => Promise.resolve(new Response(new Blob([envelope]), { status: 200 }))),
		);
		await expect(fetchMutation(CONTEXT, pingDef, {})).resolves.toMatchObject({ kind: "contract", ok: false });
	});

	it("turns a rejection that is neither an Error nor a string into a network failure carrying an Error", async () => {
		vi.stubGlobal("fetch", vi.fn<FetchImpl>().mockRejectedValue(Object.freeze({ code: "ECONNRESET" })));
		const result = await fetchMutation(CONTEXT, pingDef, {});
		expect(result).toMatchObject({ kind: "network", ok: false });
		expect(result.ok ? null : result.error).toMatchObject({ message: '{"code":"ECONNRESET"}' });
	});

	it("visits only a router's own keys", () => {
		const visited: string[] = [];
		eachRouterEntry(Object.create({ inherited: pingDef }), (key) => {
			visited.push(key);
		});
		expect(visited).toEqual([]);
	});

	it("joins a mutation's query keys to a path that already has a query string", () => {
		expect(resolveRequest("/cache?scope=all", { force: true }, { method: "POST", toQuery: ["force"] })).toEqual({ url: "/cache?scope=all&force=true", body: {} });
	});
});
