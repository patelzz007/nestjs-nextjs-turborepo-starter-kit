---
"@kit/tenancy": minor
---

Introduce `@kit/tenancy`, the tenancy mechanism: `TenancyModeSchema` (browser-safe `./contracts`), the route and fixed tenant sources generic over the product's lifecycle states, the served-tenant policy and provisioning gate by mode, the single-mode boot check (`verifyDefaultTenant`), and the rule that a machine credential may not also select a tenant. Tenant records, lifecycle rules, KYB and slugs stay in the application.
