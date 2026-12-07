# `@kit/tenancy`

The tenancy mechanism of a multi-tenant product: whether a deployment serves one tenant or many, which tenant a request is scoped to (from its `:tenantSlug`, or fixed to the configured tenant), which tenants the deployment serves, whether it may create tenants, the single-mode boot check, and the rule that a machine credential (an API key) names its tenant and may not also select one.

Tenant records, lifecycle rules (who is served when suspended or deleted), KYB, slugs and onboarding stay in the product. Everything here is generic over the product's lifecycle-state type.

| | |
|---|---|
| **Runtime** | Any (no Node APIs); `./contracts` is browser- and mobile-safe |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser bundles import `./contracts` only |

## Public exports

| Entry | Exports |
|---|---|
| `@kit/tenancy/contracts` | `TenancyModeSchema`, `TenancyMode` |
| `@kit/tenancy` | `RouteTenantSource`, `FixedTenantSource`, `selectTenantSource`, `tenantResolution` and their types (`TenantSource`, `TenantRouteLookup`, `TenantRouteRecord`, `TenantResolution`, `TenantRouteCachePort`); `ModeServedTenantPolicy`, `ModeTenantProvisioningGate`, `TenancyModeSource`; `verifyDefaultTenant`, `DefaultTenantMissingError`; `rejectMachineTenantSelector` |

## Options

Classes take their collaborators in the constructor (the lookup, the configured tenant id, the mode source); a NestJS product subclasses them with `@Injectable()`. The package never reads `process.env`.

## Required models

None. The product's tenant table is read through `TenantRouteLookup`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
