// The tenancy mechanism: single or multi mode, the request's tenant resolved from its route (or fixed to the
// configured tenant), which tenants a deployment serves, whether it may create tenants, the single-mode boot check
// and the machine-credential selector rule. Tenant records, lifecycle rules and onboarding stay in the product.
export { TenancyModeSchema, type TenancyMode } from "./contracts";
export { DefaultTenantMissingError, verifyDefaultTenant, type DefaultTenantCheck } from "./default-tenant-check";
export { rejectMachineTenantSelector, type SelectorRequestParts } from "./machine-tenant-selector";
export { ModeServedTenantPolicy, ModeTenantProvisioningGate, type ServedTenantPolicy, type TenancyModeSource, type TenantProvisioningGate } from "./mode-policies";
export {
	FixedTenantSource,
	RouteTenantSource,
	selectTenantSource,
	tenantResolution,
	type TenantResolution,
	type TenantRouteCachePort,
	type TenantRouteLookup,
	type TenantRouteRecord,
	type TenantSource,
	type TenantSourceRequest,
} from "./tenant-source";
