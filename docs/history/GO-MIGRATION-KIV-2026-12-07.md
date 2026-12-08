# Go migration — KIV (2026-12-07)

The owner put the NestJS → Go (Gin) migration (`docs/architecture/go-migration-plan.md`) on hold on 2026-12-07:
"As of now it's safe to assume that it isn't. It's under KIV status as of now."

| Item | State |
|---|---|
| Status | **KIV** (kept in view): not cancelled, not scheduled |
| What goes ahead instead | The NestJS architecture simplification (`docs/architecture-simplification/`), every step on NestJS |
| `docs/architecture/go-migration-plan.md` | Generated from Notion, so its status line is changed **in Notion by the owner** (the docs sync then brings it here). It is not edited locally |
| `apps/api-go` | Not created; nothing in the repository depends on the migration |
| Earlier dates (launch 2026-12-18, then 2027-02-05 / 2027-03-12 estimates) | No longer planned |

If the migration resumes, the simplification makes it smaller: fewer layers (no command bus, no per-context
unit-of-work wiring, no generic repository engine) means fewer things to port and less parity to prove.
