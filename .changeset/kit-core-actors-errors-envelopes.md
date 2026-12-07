---
"@kit/core": minor
---

Add the rest of the kernel. Each binding is made once in the product:

- **Actor model:** `defineActorContext`, `ActorContext<TOperation>`, `actingUserId` and `actingInTenant`, bound to the product's system-operation catalogue.
- **`UnitOfWork<TScope, TOperation>`.**
- **Domain errors:** the base `DomainError`, whose `code` the product narrows to its own code list.
- **Application errors:** `AppError` and its subclasses, with `STANDARD_ERROR_MESSAGES` and framework-free HTTP status helpers.
- **`SystemCommandRunner`**, with its audit, correlation and alert ports.

`./contracts` gains the success and error envelopes, the list-query grammar, `DataValue` and the runtime-narrowing helpers, all moved from `@workspace/shared`.
