// routerFromContract (plan F-01): every contract leaf becomes a procedure on its own, and overrides change, omit or add
// nodes. Exercised on a small contract of its own, so each rule is visible without the product's 477 leaves.
import { defineContract, defineFileContract, fileResponse, singleResponse } from "@workspace/shared";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { defineMutation, defineQuery, isErasedProcedureDef, type ApiQueryKey } from "../router-model";
import { assertRouterFromContract, omitFromRouter, pathKeyOf, RouterOmission, routerFromContract } from "../router-from-contract";

const ItemSchema = z.object({ id: z.string() });
const ItemPathSchema = z.object({ tenantSlug: z.string(), itemId: z.string() });

const CONTRACT = {
	items: {
		list: defineContract({ method: "GET", path: "/tenants/:tenantSlug/items", input: z.object({ tenantSlug: z.string() }), response: singleResponse(z.array(ItemSchema)) }),
		detail: defineContract({ method: "GET", path: "/tenants/:tenantSlug/items/:itemId", input: ItemPathSchema, response: singleResponse(ItemSchema) }),
		create: defineContract({
			method: "POST",
			path: "/tenants/:tenantSlug/items",
			input: z.object({ tenantSlug: z.string(), name: z.string() }),
			response: singleResponse(ItemSchema),
		}),
		export: defineFileContract({
			method: "GET",
			path: "/tenants/:tenantSlug/items/export",
			input: z.object({ tenantSlug: z.string() }),
			response: fileResponse(["text/csv"]),
		}),
	},
	status: defineContract({ method: "GET", path: "/status", input: z.undefined(), response: singleResponse(z.object({ ok: z.boolean() })), access: "public" }),
	machine: {
		report: defineContract({ method: "POST", path: "/machine/report", input: z.object({ load: z.number() }), response: singleResponse(z.object({ ok: z.boolean() })) }),
	},
};

describe("pathKeyOf", () => {
	it("keeps a path's literal segments and fills each parameter from the scope", () => {
		expect(pathKeyOf("/tenants/:tenantSlug/items/:itemId", { tenantSlug: "acme", itemId: "i-1" })).toEqual(["tenants", "acme", "items", "i-1"]);
	});

	it("reads a parameter the scope lacks as null, and a path without parameters as itself", () => {
		expect(pathKeyOf("/tenants/:tenantSlug/items", undefined)).toEqual(["tenants", null, "items"]);
		expect(pathKeyOf("/status", undefined)).toEqual(["status"]);
	});
});

describe("routerFromContract", () => {
	it("derives a query keyed by its path, a mutation as it is, and leaves a file download out", () => {
		const router = routerFromContract(CONTRACT, {});

		expect(router.items.list.kind).toBe("query");
		expect(router.items.list.queryKey({ tenantSlug: "acme" })).toEqual(["tenants", "acme", "items", { tenantSlug: "acme" }]);
		expect(router.items.detail.scopeKey({ tenantSlug: "acme", itemId: "i-1" })).toEqual(["tenants", "acme", "items", "i-1"]);
		expect(router.items.create).toMatchObject({ kind: "mutation", method: "POST", path: "/tenants/:tenantSlug/items" });
		expect(Object.hasOwn(router.items, "export")).toBe(false);
	});

	it("keys a query without input by its path alone, and carries the contract's access", () => {
		const router = routerFromContract(CONTRACT, {});

		expect(router.status.queryKey(undefined)).toEqual(["status"]);
		expect(router.status.access).toBe("public");
		expect(router.items.list.access).toBe("authenticated");
	});

	it("uses an override in place of the derived procedure", () => {
		const router = routerFromContract(CONTRACT, {
			items: {
				detail: defineQuery(CONTRACT.items.detail, { scope: ({ tenantSlug }: { readonly tenantSlug: string }): ApiQueryKey => ["tenant", tenantSlug, "items", "detail"] }),
				create: defineMutation(CONTRACT.items.create, { baseOptions: { headers: { "X-Test": "1" } } }),
			},
		});

		expect(router.items.detail.scopeKey({ tenantSlug: "acme" })).toEqual(["tenant", "acme", "items", "detail"]);
		expect(router.items.create.baseOptions?.headers).toEqual({ "X-Test": "1" });
		// The rest of the branch is still derived.
		expect(router.items.list.scopeKey({ tenantSlug: "acme" })).toEqual(["tenants", "acme", "items"]);
	});

	it("leaves out a leaf or a branch an omission names", () => {
		const router = routerFromContract(CONTRACT, { machine: omitFromRouter("machine-only"), status: omitFromRouter("not for apps") });

		expect(Object.hasOwn(router, "machine")).toBe(false);
		expect(Object.hasOwn(router, "status")).toBe(false);
		expect(Object.hasOwn(router, "items")).toBe(true);
	});

	it("adds a node only the overrides have, and ignores an omission of a key the contract lacks", () => {
		const extra = routerFromContract(CONTRACT.machine, {});
		const router = routerFromContract(CONTRACT, { extra, ghost: omitFromRouter("nothing to omit") });

		expect(router.extra.report.kind).toBe("mutation");
		expect(Object.hasOwn(router, "ghost")).toBe(false);
	});

	it("can turn a file download into a procedure when an override asks for one", () => {
		const download = defineQuery(
			defineContract({ method: "GET", path: "/tenants/:tenantSlug/items/export", input: z.object({ tenantSlug: z.string() }), response: singleResponse(z.string()) }),
			{ scope: (): ApiQueryKey => ["export"] },
		);
		const router = routerFromContract(CONTRACT, { items: { export: download } });

		expect(isErasedProcedureDef(router.items.export)).toBe(true);
	});

	it("refuses a contract or override node that is not an object", () => {
		expect(() => routerFromContract({ broken: 3 }, {})).toThrow("must be an object");
		expect(() => routerFromContract(CONTRACT, { items: "nope" })).toThrow("must be an object");
	});
});

describe("RouterOmission", () => {
	it("keeps the reason it was given and reads as an omission", () => {
		const omission = omitFromRouter("machine-only");

		expect(omission).toBeInstanceOf(RouterOmission);
		expect(omission.kind).toBe("omitted");
		expect(omission.reason).toBe("machine-only");
	});
});

describe("assertRouterFromContract", () => {
	it("accepts a router with every kept entry", () => {
		const router = routerFromContract(CONTRACT, {});

		expect(() => {
			assertRouterFromContract(router, CONTRACT, {});
		}).not.toThrow();
	});

	it("names a contract entry the router is missing", () => {
		expect(() => {
			assertRouterFromContract({ items: {} }, CONTRACT, {});
		}).toThrow('missing "status"');
	});

	it("names an override-only entry the router is missing, and lets an omitted one be absent", () => {
		const router = routerFromContract(CONTRACT, {});

		expect(() => {
			assertRouterFromContract(router, CONTRACT, { extra: {} });
		}).toThrow('missing the override "extra"');
		expect(() => {
			assertRouterFromContract({ items: {} }, CONTRACT, { status: omitFromRouter("x"), machine: omitFromRouter("y") });
		}).not.toThrow();
	});
});
