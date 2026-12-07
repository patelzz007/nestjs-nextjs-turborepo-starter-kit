import type {
	TenantResolution as KitTenantResolution,
	TenantRouteLookup as KitTenantRouteLookup,
	TenantRouteRecord as KitTenantRouteRecord,
	TenantSource as KitTenantSource,
} from "@kit/tenancy";
import type { TenantLifecycleState } from "@workspace/shared";

// The tenancy mechanism is @kit/tenancy's; here it is bound once to this product's tenant lifecycle states.

/** What a tenant source resolved for one request. `none` is a route that has no tenant. */
export type TenantResolution = KitTenantResolution<TenantLifecycleState>;

/**
 * Where this process's tenant id comes from. Single mode binds `FixedTenantSource`; multi mode binds
 * `RouteTenantSource`. Nothing else branches on the mode.
 */
export type TenantSource = KitTenantSource<TenantLifecycleState>;

/** A live tenant row the slug lookup returns. */
export type TenantRouteRecord = KitTenantRouteRecord<TenantLifecycleState>;

/** Reads a tenant by id or by the route key (current slug, previous slug, or id). */
export type TenantRouteLookup = KitTenantRouteLookup<TenantLifecycleState>;

/** Nest token for the mode-selected {@link TenantSource}. */
export const TENANT_SOURCE = Symbol("TENANT_SOURCE");
