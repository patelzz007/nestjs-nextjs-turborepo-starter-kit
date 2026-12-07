---
"@kit/database": minor
---

Introduce `@kit/database`: the fail-closed RLS context bound to a product's system-operation registry (`defineRlsContext`), the RLS session variables, and `RlsPool`, which switches every checkout to a configured runtime role. Moved from the API's `prisma/` folder; the product's registry, roles and policies stay in the application.
