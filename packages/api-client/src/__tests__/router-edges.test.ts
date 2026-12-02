import { DataValueSchema, singleResponse } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { apiRouter, assertCompleteRouterTree, defineQuery, mapRouterTree, resolveRequest } from "../router";

describe("resolveRequest: path parameters", () => {
	it.each<[string, string | number | boolean | null | undefined, string]>([
		["a string", "r1", "/rewards/r1"],
		["a number", 42, "/rewards/42"],
		["a boolean", true, "/rewards/true"],
		["null", null, "/rewards/null"],
		["a missing value", undefined, "/rewards/"],
	])("writes %s into the path", (_case, id, url) => {
		expect(resolveRequest("/rewards/:id", { id }).url).toBe(url);
	});

	it("writes an object parameter as JSON (defensive: contracts only allow primitives there)", () => {
		expect(resolveRequest("/rewards/:id", { id: { nested: 1 } }).url).toBe(`/rewards/${encodeURIComponent('{"nested":1}')}`);
	});
});

describe("resolveRequest: query strings", () => {
	it("appends to a path that already carries a query", () => {
		expect(resolveRequest("/rewards?view=grid", { page: 2 }).url).toBe("/rewards?view=grid&page=2");
	});

	it("drops undefined keys and sends nothing extra when nothing is left", () => {
		expect(resolveRequest("/rewards", { page: undefined })).toEqual({ url: "/rewards" });
	});

	it("serializes nested filters as bracket keys and lists as commas", () => {
		const { url } = resolveRequest("/rewards", { filter: { status: { in: ["LIVE", "DRAFT"] } } });

		expect(decodeURIComponent(url)).toBe("/rewards?filter[status][in]=LIVE,DRAFT");
	});

	it("routes a mutation's toQuery keys to the query string, skipping undefined ones, and the rest to the body", () => {
		expect(resolveRequest("/cache/:scope", { scope: "rewards", force: true, dryRun: undefined, reason: "rotate" }, { method: "POST", toQuery: ["force", "dryRun"] })).toEqual({
			url: "/cache/rewards?force=true",
			body: { reason: "rotate" },
		});
		expect(resolveRequest("/cache/:scope", { scope: "all", force: false }, { method: "DELETE", toQuery: ["force"] })).toEqual({ url: "/cache/all?force=false", body: {} });
	});
});

describe("mapRouterTree", () => {
	const leaf = defineQuery({ method: "GET", path: "/ping", input: z.undefined(), response: singleResponse(DataValueSchema) }, { scope: (): string[] => ["ping"] });

	it("refuses a router entry that is neither a procedure nor a nested router", () => {
		expect(() => mapRouterTree({ broken: 42 }, { leaf: () => ({}), router: () => ({}) })).toThrow("Invalid router node");
		expect(() => mapRouterTree({ broken: "GET /ping" }, { leaf: () => ({}), router: () => ({}) })).toThrow("Invalid router node");
	});

	it("binds a leaf and a nested router, settling both keys", () => {
		const { nodes, settledKeys } = mapRouterTree({ ping: leaf, nested: { ping: leaf } }, { leaf: () => ({ kind: "leaf" }), router: () => ({ kind: "router" }) });

		expect(nodes).toEqual({ ping: { kind: "leaf" }, nested: { kind: "router" } });
		expect([...settledKeys]).toEqual(["ping", "nested"]);
	});

	it("leaves out a leaf the mapper declines, still settling its key (the read-only server caller drops mutations)", () => {
		let leavesSeen = 0;
		const bindFirstOnly = (): { readonly kind: string } | undefined => {
			leavesSeen += 1;
			return leavesSeen === 1 ? { kind: "leaf" } : undefined;
		};
		const { nodes, settledKeys } = mapRouterTree({ ping: leaf, write: leaf }, { leaf: bindFirstOnly, router: () => ({}) });

		expect(Object.keys(nodes)).toEqual(["ping"]);
		expect("write" in nodes).toBe(false);
		expect([...settledKeys]).toEqual(["ping", "write"]);
	});
});

describe("assertCompleteRouterTree", () => {
	it("throws when a router key was never bound", () => {
		expect(() => {
			assertCompleteRouterTree({ a: 1, b: 2 }, { a: 1 }, new Set(["a"]));
		}).toThrow("one or more router entries were not bound");
	});
});

describe("feature flag bundle scope", () => {
	it("keys the bundle per app, tenant and location, blank for the ones not given", () => {
		expect(apiRouter.featureFlags.bundle.queryKey({ app: "web" })).toEqual(expect.arrayContaining(["feature-flags", "bundle", "web", "", ""]));
		expect(apiRouter.featureFlags.bundle.queryKey({ app: "merchant", tenantId: "t1", locationId: "l1" })).toEqual(
			expect.arrayContaining(["feature-flags", "bundle", "merchant", "t1", "l1"]),
		);
	});
});
