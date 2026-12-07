// ============================================
// mode-policies.ts — what single and multi tenancy allow
// ============================================
// Design: small Strategy objects behind two ports (`ServedTenantPolicy`, `TenantProvisioningGate`), each over the
// injected mode source (Dependency Inversion). The only place the mode decides these two questions.

import type { TenancyMode } from "./contracts";

/** The deployment's tenancy: its mode and, in single mode, the one tenant it serves. */
export interface TenancyModeSource {
	readonly mode: TenancyMode;
	/** The configured tenant of a single-mode deployment (the product decides what multi mode does). */
	defaultTenantId(): string;
}

/**
 * Which tenants this deployment serves. A multi-tenant deployment serves every tenant. A single-tenant deployment
 * serves only its configured tenant: a row of another tenant still in the database (an old import, a mode switch)
 * is not reachable through it — not by a store or location id, not by an API key.
 */
export interface ServedTenantPolicy {
	servesTenant(tenantId: string): boolean;
}

/**
 * Whether this deployment may create new tenants. A multi-tenant deployment does; a single-tenant deployment serves
 * the one configured tenant and refuses to create a second.
 */
export interface TenantProvisioningGate {
	isProvisioningAllowed(): boolean;
}

/**
 * Multi mode serves every tenant; single mode serves only its configured tenant.
 *
 * **How to use:** `new ModeServedTenantPolicy(tenancy).servesTenant(row.tenantId)`.
 * **Where to use:** every lookup by store, location or key id (where no tenant slug was resolved).
 * **Design:** Strategy behind {@link ServedTenantPolicy}; constructor injection of the mode.
 */
export class ModeServedTenantPolicy implements ServedTenantPolicy {
	private readonly _tenancy: TenancyModeSource;

	/**
	 * Binds the policy to the deployment's tenancy.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(tenancy: TenancyModeSource) {
		this._tenancy = tenancy;
	}

	/**
	 * Whether `tenantId` is reachable through this deployment.
	 *
	 * **How to use:** `if (!policy.servesTenant(id)) throw notFound()`.
	 * **Where to use:** tenant-owned lookups.
	 * **Design:** pure predicate over the injected mode.
	 */
	public servesTenant(tenantId: string): boolean {
		return this._tenancy.mode === "multi" || tenantId === this._tenancy.defaultTenantId();
	}
}

/**
 * Multi mode creates tenants; single mode serves only its configured tenant.
 *
 * **How to use:** `if (!gate.isProvisioningAllowed()) throw forbidden()`.
 * **Where to use:** the "create tenant" use case.
 * **Design:** Strategy behind {@link TenantProvisioningGate}; Interface Segregation (it needs only `mode`).
 */
export class ModeTenantProvisioningGate implements TenantProvisioningGate {
	private readonly _tenancy: Pick<TenancyModeSource, "mode">;

	/**
	 * Binds the gate to the deployment's mode.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(tenancy: Pick<TenancyModeSource, "mode">) {
		this._tenancy = tenancy;
	}

	/**
	 * Whether a new tenant may be created.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** tenant provisioning.
	 * **Design:** pure predicate over the injected mode.
	 */
	public isProvisioningAllowed(): boolean {
		return this._tenancy.mode === "multi";
	}
}
