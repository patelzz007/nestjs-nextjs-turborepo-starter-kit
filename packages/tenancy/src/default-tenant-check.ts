// ============================================
// default-tenant-check.ts — a single-tenant deployment refuses to boot without its tenant
// ============================================
// Design: a fail-fast boot check over injected ports (Dependency Inversion: the lookup, the lifecycle rule and the
// operator message are the product's).

import type { TenancyModeSource } from "./mode-policies";
import type { TenantRouteLookup, TenantRouteRecord } from "./tenant-source";

/**
 * The configured single-tenant tenant does not exist, or may not be served: the process refuses to start.
 *
 * **How to use:** let it fail the boot; tests assert it with `rejects.toThrow(DefaultTenantMissingError)`.
 * **Where to use:** thrown only by {@link verifyDefaultTenant}.
 * **Design:** a typed error (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class DefaultTenantMissingError extends Error {
	/**
	 * Carries the operator-facing refusal.
	 *
	 * **How to use:** thrown by {@link verifyDefaultTenant}; never constructed by callers.
	 * **Where to use:** the boot check only.
	 * **Design:** typed error constructor.
	 */
	public constructor(message: string) {
		super(message);
		this.name = "DefaultTenantMissingError";
	}
}

/** What the boot check needs from the product. */
export interface DefaultTenantCheck<TState extends string> {
	readonly tenancy: TenancyModeSource;
	readonly lookup: TenantRouteLookup<TState>;
	/** Whether the product's lifecycle rule would serve this tenant at all (a deleted one would not). */
	readonly isServable: (tenant: TenantRouteRecord<TState>) => boolean;
	/** The refusal an operator reads: which setting is wrong and what to do about it. */
	readonly missingMessage: (tenantId: string) => string;
}

/**
 * Boot check of a single-tenant deployment: the configured tenant must exist and be servable, so a bad configuration
 * refuses to start rather than boot and answer 404 to every request. Returns the tenant it verified, or `null` in
 * multi mode (nothing to verify).
 *
 * **How to use:** `await verifyDefaultTenant({ tenancy, lookup, isServable, missingMessage })` in `onApplicationBootstrap`.
 * **Where to use:** service start-up, before accepting traffic.
 * **Design:** fail-fast guard over injected ports.
 */
export async function verifyDefaultTenant<TState extends string>(check: DefaultTenantCheck<TState>): Promise<string | null> {
	if (check.tenancy.mode === "multi") {
		return null;
	}
	const tenantId = check.tenancy.defaultTenantId();
	const tenant = await check.lookup.findLiveById(tenantId);
	if (tenant === null || !check.isServable(tenant)) {
		throw new DefaultTenantMissingError(check.missingMessage(tenantId));
	}
	return tenantId;
}
