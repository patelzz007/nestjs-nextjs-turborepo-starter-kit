---
"@kit/rls": minor
---

Introduce `@kit/rls`: row-level security as code for PostgreSQL. Renders a product's declared roles, helper functions, triggers, table policies and RESTRICTIVE tenant boundaries into deterministic SQL files; validates the apply order (helpers and roles defined before use, no stray hand-written file); applies each file in one transaction with a lock timeout and a deadlock retry; revokes withheld privileges after the blanket grant; installs the row-audit trigger; writes the security manifest the doctor reads; and checks hand-written SQL against the Prisma schema. Moved from the API's `prisma/security`; the product's roles, rule catalogue and table policies stay in the application.
