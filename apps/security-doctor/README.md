# security-doctor

A small Go program that checks a **deployed** PostgreSQL database enforces tenant isolation as `apps/api/prisma/security`
declares it (tenant isolation plan, part B; [ADR 098](../../docs/adr/098-restrictive-tenant-boundary.md)). It reads
`apps/api/prisma/rls/manifest.json`, connects with `DATABASE_URL` and only ever reads. It is Go so ops can run one static
binary on any server without Node, and so it never runs inside the API's request. What each finding means and how to fix
it: [the security doctor runbook](../../docs/technical/operations/security-doctor.md).

| Check | What it proves |
|---|---|
| B.1 | None of the application's roles is a member of another role |
| B.2 | None of them owns an application table |
| B.3 | None of them holds TRUNCATE, REFERENCES or TRIGGER; `app_runtime` holds none of its withheld privileges |
| B.4 | Every tenant table has its RESTRICTIVE tenant boundary, unchanged in shape |
| B.5 | Every tenant table has an index led by `tenantId` |
| B.6 | The pooler login (when it exists) is NOINHERIT, defaults to `app_runtime` and belongs to nothing else |
| B.7 | `--active`: bound to tenant A, `app_runtime` sees none of tenant B's rows; no tenant setting survives a transaction |

## Structure

| Path | What |
|---|---|
| `main.go` | Flags, exit codes (0 healthy, 1 finding, 2 usage/connection) |
| `internal/manifest` | Reads and validates the manifest (refuses an unknown version or field) |
| `internal/checks` | B.1–B.6, one file per check, pure functions over facts |
| `internal/catalog` | The facts, read from PostgreSQL's catalogues with pgx |
| `internal/probe` | B.7, over a small `Database` interface |
| `internal/pgprobe` | B.7's database over pgx |
| `internal/report` | Text and `--json` output |
| `internal/dbtest` | Integration-test helpers (build tag `integration`) |

Tests sit beside the code as `_test.go` (Go's own convention: the one exception to the repository's `__tests__/`
rule, scoped to Go). Integration tests carry the `integration` build tag.

## Getting started

Needs Go 1.27 (`go.mod` pins it) and, for lint, `golangci-lint` 2.

```bash
DATABASE_URL=postgresql://… pnpm --filter @workspace/security-doctor run doctor             # catalogue checks
DATABASE_URL=postgresql://… pnpm --filter @workspace/security-doctor run doctor --active    # + the two-tenant probe
pnpm --filter @workspace/security-doctor build                                              # static binary in dist/
```

Keep the `run`: `pnpm doctor` is a built-in pnpm command (it checks pnpm's own installation), and pnpm runs it instead
of this package's `doctor` script when `run` is left out. Put flags straight after `doctor`, with no `--`: pnpm passes a
`--` through to the program, which refuses it.

On a development database, `--active` reports **inconclusive** for every tenant table whose seed rows belong to one
tenant only. That is by design (an untested table isn't a pass); add `--production` to see them as warnings.

| Script | Runs |
|---|---|
| `format` | `gofmt -w .` |
| `lint` | `gofmt -l` must print nothing, then `golangci-lint run` (`.golangci.yml`) |
| `typecheck` | `go vet`, with and without the `integration` tag |
| `test` | Unit tests; the pure packages must be at 100% statement coverage |
| `test:integration` | Unit + integration tests against `SECURITY_DOCTOR_TEST_DATABASE_URL` (a throwaway database); every package at 100%. `e2e/rls/security-doctor.e2e-spec.ts` runs it on the e2e worker's database |

## Key conventions

- What "correct" means lives only in `apps/api/prisma/security`; the doctor never re-declares a role, privilege or policy.
- Standard library plus `pgx` (`github.com/jackc/pgx/v5`, the PostgreSQL driver) only. Any further dependency needs a reason here.
- No `any` / `interface{}` (`forbidigo` + `revive use-any`), errors wrapped with `%w` (`errorlint`, `wrapcheck`), no panics.
- Read-only, always: it never writes, migrates or seeds.
- Rules: [rules/10](../../rules/10-security-auth-authorization.md), [rules/31](../../rules/31-multi-tenancy-and-tenant-isolation.md).

## Environment variables

| Name | Purpose | Required |
|---|---|---|
| `DATABASE_URL` | The database to check (credentials come only from here, never a flag) | Yes |
| `SECURITY_DOCTOR_TEST_DATABASE_URL` | A throwaway database for `test:integration` | Only for integration tests |
