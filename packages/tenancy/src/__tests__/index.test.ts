import { NotFoundError, ValidationError } from "@kit/core";
import { describe, expect, it, vi } from "vitest";

import {
	DefaultTenantMissingError,
	FixedTenantSource,
	ModeServedTenantPolicy,
	ModeTenantProvisioningGate,
	rejectMachineTenantSelector,
	RouteTenantSource,
	selectTenantSource,
	TenancyModeSchema,
	tenantResolution,
	verifyDefaultTenant,
	type SelectorRequestParts,
	type TenancyModeSource,
	type TenantRouteLookup,
	type TenantRouteRecord,
} from "../index";

type State = "ACTIVE" | "DELETED";

const ACME: TenantRouteRecord<State> = { id: "t-acme", slug: "acme", lifecycleState: "ACTIVE" };
const OTHER: TenantRouteRecord<State> = { id: "t-other", slug: "other", lifecycleState: "ACTIVE" };

function lookupOf(...records: TenantRouteRecord<State>[]): TenantRouteLookup<State> {
	return {
		findLiveById: (tenantId: string): Promise<TenantRouteRecord<State> | null> => Promise.resolve(records.find((record) => record.id === tenantId) ?? null),
		findLiveByRouteKey: (routeKey: string): Promise<TenantRouteRecord<State> | null> =>
			Promise.resolve(records.find((record) => record.slug === routeKey || record.id === routeKey) ?? null),
	};
}

const SINGLE: TenancyModeSource = { mode: "single", defaultTenantId: (): string => "t-acme" };
const MULTI: TenancyModeSource = {
	mode: "multi",
	defaultTenantId: (): string => {
		throw new Error("multi mode has no default tenant");
	},
};

describe("the package entry", () => {
	it("re-exports the browser-safe mode", () => {
		expect(TenancyModeSchema.parse("multi")).toBe("multi");
	});
});

describe("RouteTenantSource (multi mode)", () => {
	const source = new RouteTenantSource(lookupOf(ACME));

	it("has no tenant on a route without a slug, and resolves a known slug", async () => {
		await expect(source.resolve({})).resolves.toEqual({ kind: "none" });
		await expect(source.resolve({ tenantSlug: "acme" })).resolves.toEqual({ kind: "tenant", tenantId: "t-acme", lifecycleState: "ACTIVE" });
	});

	it("answers 404 to an unknown slug", async () => {
		await expect(source.resolve({ tenantSlug: "nope" })).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("FixedTenantSource (single mode)", () => {
	const source = new FixedTenantSource(lookupOf(ACME, OTHER), (): string => "t-acme");

	it("has no tenant without a slug, and resolves only the configured tenant", async () => {
		await expect(source.resolve({})).resolves.toEqual({ kind: "none" });
		await expect(source.resolve({ tenantSlug: "acme" })).resolves.toEqual(tenantResolution(ACME));
	});

	it("answers 404 to another tenant's slug and to an unknown one", async () => {
		await expect(source.resolve({ tenantSlug: "other" })).rejects.toThrow("Tenant not found");
		await expect(source.resolve({ tenantSlug: "nope" })).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("mode policies", () => {
	it("selects the fixed source in single mode and the route source in multi mode", () => {
		const fixed = new FixedTenantSource(lookupOf(), (): string => "t");
		const route = new RouteTenantSource(lookupOf());

		expect(selectTenantSource("single", fixed, route)).toBe(fixed);
		expect(selectTenantSource("multi", fixed, route)).toBe(route);
	});

	it("serves every tenant in multi mode and only the configured one in single mode", () => {
		expect(new ModeServedTenantPolicy(MULTI).servesTenant("t-any")).toBe(true);
		expect(new ModeServedTenantPolicy(SINGLE).servesTenant("t-acme")).toBe(true);
		expect(new ModeServedTenantPolicy(SINGLE).servesTenant("t-other")).toBe(false);
	});

	it("creates tenants only in multi mode", () => {
		expect(new ModeTenantProvisioningGate(MULTI).isProvisioningAllowed()).toBe(true);
		expect(new ModeTenantProvisioningGate(SINGLE).isProvisioningAllowed()).toBe(false);
	});
});

describe("verifyDefaultTenant", () => {
	const message = (tenantId: string): string => `DEFAULT=${tenantId} is not live`;

	it("does nothing in multi mode", async () => {
		const lookup = lookupOf();
		const findLiveById = vi.spyOn(lookup, "findLiveById");

		await expect(verifyDefaultTenant({ tenancy: MULTI, lookup, isServable: (): boolean => true, missingMessage: message })).resolves.toBeNull();
		expect(findLiveById).not.toHaveBeenCalled();
	});

	it("returns the configured tenant when it exists and is servable", async () => {
		await expect(verifyDefaultTenant({ tenancy: SINGLE, lookup: lookupOf(ACME), isServable: (): boolean => true, missingMessage: message })).resolves.toBe("t-acme");
	});

	it("refuses a missing tenant and one the lifecycle rule would not serve", async () => {
		await expect(verifyDefaultTenant({ tenancy: SINGLE, lookup: lookupOf(), isServable: (): boolean => true, missingMessage: message })).rejects.toThrow(
			new DefaultTenantMissingError("DEFAULT=t-acme is not live"),
		);
		await expect(verifyDefaultTenant({ tenancy: SINGLE, lookup: lookupOf(ACME), isServable: (): boolean => false, missingMessage: message })).rejects.toBeInstanceOf(
			DefaultTenantMissingError,
		);
	});
});

describe("rejectMachineTenantSelector", () => {
	it("accepts a request that names no tenant, whatever its parts are", () => {
		expect((): void => {
			rejectMachineTenantSelector({ params: { id: "1" }, query: undefined, body: "raw text" });
		}).not.toThrow();
	});

	type Part = Readonly<Record<string, string>>;
	const requests: readonly SelectorRequestParts<Part, Part, Part>[] = [
		{ params: { tenantSlug: "acme" }, query: {}, body: {} },
		{ params: {}, query: { tenantId: "t" }, body: {} },
		{ params: {}, query: {}, body: { tenantId: "t" } },
	];

	it.each(requests)("refuses a second tenant selector in the path, the query or the body", (request: SelectorRequestParts<Part, Part, Part>) => {
		expect((): void => {
			rejectMachineTenantSelector(request);
		}).toThrow(ValidationError);
	});
});
