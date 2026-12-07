---
"@kit/authorization": minor
---

Introduce `@kit/authorization`. It provides deny-by-default `AccessDecider` with the role, grant, share and ownership allow paths, generic over a product's resources, actions and share levels. It also provides `StoreScope` and the administration policies (`RbacEscalationPolicy`, `SeparationOfDutiesPolicy`, `assertProtectedRolesKeepAHolder`, `resolvePermissionHolders`), each refusing with the product's own error. A test keeps the product's catalogue nouns out of the package.
