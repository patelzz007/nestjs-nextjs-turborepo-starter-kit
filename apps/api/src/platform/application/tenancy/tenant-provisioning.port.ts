/**
 * Nest token for the deployment's `TenantProvisioningGate` (`@kit/tenancy`): whether it may create new tenants. A
 * multi-tenant deployment provisions a merchant's tenant from an invite; a single-tenant one refuses a second tenant.
 */
export const TENANT_PROVISIONING_GATE = Symbol("TENANT_PROVISIONING_GATE");
