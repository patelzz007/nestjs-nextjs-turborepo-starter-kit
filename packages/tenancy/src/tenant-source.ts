// ============================================
// tenant-source.ts — where a request's tenant comes from, in single and multi mode
// ============================================
// Design: Strategy (`TenantSource`) with one implementation per mode, chosen in exactly one place
// (`selectTenantSource`); the tenant lookup is a port (Dependency Inversion). The result is a discriminated union.

import { NotFoundError } from "@kit/core";

import type { TenancyMode } from "./contracts";

/** What a tenant source resolved for one request. `none` is a route that has no tenant. */
export type TenantResolution<TState extends string> = { readonly kind: "tenant"; readonly tenantId: string; readonly lifecycleState: TState } | { readonly kind: "none" };

/** The route input a tenant source needs. A missing slug is a route that is not tenant-scoped. */
export interface TenantSourceRequest {
	readonly tenantSlug?: string;
}

/** Where a request's tenant id comes from. Single mode binds a fixed source; multi mode a route source. */
export interface TenantSource<TState extends string> {
	resolve(request: TenantSourceRequest): Promise<TenantResolution<TState>>;
}

/** A live tenant row the lookup returns, with the product's lifecycle state. */
export interface TenantRouteRecord<TState extends string> {
	readonly id: string;
	readonly slug: string;
	readonly lifecycleState: TState;
}

/** Reads a live tenant by id or by the route key (current slug, previous slug, or id). */
export interface TenantRouteLookup<TState extends string> {
	/** The single-tenant boot check's read of the configured tenant. */
	findLiveById(tenantId: string): Promise<TenantRouteRecord<TState> | null>;
	findLiveByRouteKey(routeKey: string): Promise<TenantRouteRecord<TState> | null>;
}

/** Drops a tenant's cached route lookups everywhere, after its lifecycle changed. */
export interface TenantRouteCachePort {
	invalidateTenant(tenantId: string): Promise<void>;
}

/**
 * The resolution for a row the lookup already loaded.
 *
 * **How to use:** `return tenantResolution(row)`.
 * **Where to use:** a custom {@link TenantSource}.
 * **Design:** pure mapping.
 */
export function tenantResolution<TState extends string>(record: TenantRouteRecord<TState>): TenantResolution<TState> {
	return { kind: "tenant", tenantId: record.id, lifecycleState: record.lifecycleState };
}

/**
 * The one "tenant not found" answer (a 404 that says nothing about other tenants).
 *
 * **Design:** error factory shared by both sources.
 */
function tenantNotFound(): NotFoundError {
	return new NotFoundError({ message: "Tenant not found" });
}

/**
 * Multi mode. The tenant is the `:tenantSlug` segment: the current slug, a previous slug, or the id. A route with
 * no slug has no tenant. An unknown slug is a 404.
 *
 * **How to use:** `new RouteTenantSource(lookup).resolve({ tenantSlug: params.tenantSlug })`.
 * **Where to use:** the tenant guard of a multi-tenant deployment (via {@link selectTenantSource}).
 * **Design:** Strategy implementation; constructor injection of the lookup.
 */
export class RouteTenantSource<TState extends string> implements TenantSource<TState> {
	private readonly _lookup: TenantRouteLookup<TState>;

	/**
	 * Binds the source to the tenant lookup.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(lookup: TenantRouteLookup<TState>) {
		this._lookup = lookup;
	}

	/**
	 * The tenant the slug names, `none` without a slug, or a 404.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** per request.
	 * **Design:** Strategy method.
	 */
	public async resolve(request: TenantSourceRequest): Promise<TenantResolution<TState>> {
		const routeKey = request.tenantSlug;
		if (routeKey === undefined) {
			return { kind: "none" };
		}
		const tenant = await this._lookup.findLiveByRouteKey(routeKey);
		if (tenant === null) {
			throw tenantNotFound();
		}
		return tenantResolution(tenant);
	}
}

/**
 * Single mode. A tenant route (`:tenantSlug`) can only name the boot-configured tenant; a slug that names a different
 * tenant is a 404 — there is no other tenant to open. A route without a slug has no tenant, exactly as in multi mode,
 * so the only difference between the modes is which tenant a slug may name.
 *
 * **How to use:** `new FixedTenantSource(lookup, () => config.defaultTenantId)`.
 * **Where to use:** the tenant guard of a single-tenant deployment (via {@link selectTenantSource}).
 * **Design:** Strategy implementation; Liskov — same contract as {@link RouteTenantSource}, narrower answer set.
 */
export class FixedTenantSource<TState extends string> implements TenantSource<TState> {
	private readonly _lookup: TenantRouteLookup<TState>;
	private readonly _defaultTenantId: () => string;

	/**
	 * Binds the source to the lookup and the configured tenant.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(lookup: TenantRouteLookup<TState>, defaultTenantId: () => string) {
		this._lookup = lookup;
		this._defaultTenantId = defaultTenantId;
	}

	/**
	 * The configured tenant when the slug names it, `none` without a slug, or a 404.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** per request.
	 * **Design:** Strategy method (one lookup).
	 */
	public async resolve(request: TenantSourceRequest): Promise<TenantResolution<TState>> {
		const routeKey = request.tenantSlug;
		if (routeKey === undefined) {
			return { kind: "none" };
		}
		// One lookup: the tenant the slug names (current slug, previous slug or id), which must be the configured one.
		const named = await this._lookup.findLiveByRouteKey(routeKey);
		if (named === null || named.id !== this._defaultTenantId()) {
			throw tenantNotFound();
		}
		return tenantResolution(named);
	}
}

/**
 * Single mode serves the fixed tenant; multi mode resolves `:tenantSlug`. The one mode branch for the source.
 *
 * **How to use:** `{ provide: TENANT_SOURCE, useFactory: () => selectTenantSource(mode, fixed, route) }`.
 * **Where to use:** the composition root.
 * **Design:** Factory selecting the Strategy (the only place the mode picks a source).
 */
export function selectTenantSource<TState extends string>(mode: TenancyMode, fixed: TenantSource<TState>, route: TenantSource<TState>): TenantSource<TState> {
	return mode === "single" ? fixed : route;
}
