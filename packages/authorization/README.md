# `@kit/authorization`

Deny by default, allow by exactly one of four paths, generic over the product's resources, actions and share levels:

- **role:** the member's role permissions, inside their stores;
- **grant:** an extra permission, unexpired, within the grant's store and the member's stores;
- **share:** one record shared at a level that gives the action;
- **ownership:** the owner reads and updates that record, never deletes it.

`AccessDecider` tries the paths in order and names the one that allowed, so audits and tests can assert why. `StoreScope` decides which stores a membership or grant reaches. The policies of authorization administration are here too:
- privilege escalation (no self-changes, the subset rule, SuperAdmin accounts);
- separation of duties;
- protected last holders;
- permission holders.

|                         |                                                                 |
| ----------------------- | --------------------------------------------------------------- |
| **Runtime**             | Any (pure)                                                      |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)    |
| **Dependencies**        | `@kit/core`; peer `zod`                                         |
| **Forbidden consumers** | None                                                            |

## Public exports

| Area | Exports |
| --- | --- |
| Decisions | `AccessDecider`, `RoleAllowPath`, `GrantAllowPath`, `ShareAllowPath` (takes the level → actions table), `OwnershipAllowPath` (takes a `RecordOwnership` port and the ownership actions), `AllowPath`, `AccessRequest`, `AccessTarget`, `AccessFacts`, `ActiveGrant`, `ActiveShare`, `AccessDecision`, `DENIED`, `AllowPathNameSchema` |
| Values | `StoreScope`, `PermissionPair`, `permissionSatisfies`, `permissionKeyOf`, `isLiveAt` |
| Policies | `RbacEscalationPolicy` (takes the product's refusal), `distinctPermissionPairs`, `SeparationOfDutiesPolicy` (rules + refusal), `assertProtectedRolesKeepAHolder`, `resolvePermissionHolders` |
| Aggregates | `RoleAggregate`, `PermissionAggregate`, `UserAuthorizationAggregate`, `SupportAccessGrantAggregate`: behaviour and invariants here, refusals injected (`RoleErrors`, `PermissionModel`, `UserAuthorizationRules`, `SupportGrantModel`). The product subclasses each with a private constructor and its static `create` / `request` / `rehydrate` built on the protected `initialState` / `requestedState` / `validState` |
| `./ability` | `abilityRules(slugs, projection)`: one unconditional `{ action, subject }` rule per known slug of a namespace, structurally CASL's raw rules, a projection and never a second policy engine. `abilityAllowsCapability(ability, slug, permissionOf)`; `CapabilityProjection`, `PermissionChecker` (only `can`). CASL itself stays in the apps |

## What stays in the product

The permission catalogue, role templates, tenant roles, the facts reader and ownership lookups (database), the errors and their codes, the kernel service and its cache, and the controllers. A test greps this package for the product's catalogue nouns, role names and database roles and fails on any.

Kept in the product on purpose:
- **The RBAC models.** `Role` carries tenant-role templates and product relations.
- **The commands.** They orchestrate the product's repositories, audit and outbox around this package's aggregates and policies.
- **The RLS rule vocabulary.** Its building blocks are `@kit/rls`'s.

The kernel cache with cross-instance invalidation joins after `@kit/cache`.

## Required models

None yet.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Every declaration is documented under `workspace/require-design-doc`.
