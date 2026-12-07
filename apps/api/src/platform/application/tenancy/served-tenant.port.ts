/**
 * Nest token for the deployment's `ServedTenantPolicy` (`@kit/tenancy`): which tenants it serves. A single-tenant
 * deployment serves only `DEFAULT_TENANT_ID`; the binding lives in the tenancy infrastructure beside the tenant source,
 * so nothing else branches on the mode.
 */
export const SERVED_TENANT_POLICY = Symbol("SERVED_TENANT_POLICY");
