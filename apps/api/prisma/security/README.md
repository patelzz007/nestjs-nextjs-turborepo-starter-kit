# Database security — declared in TypeScript, generated into SQL

Everything PostgreSQL enforces about who may touch which row is declared here, in TypeScript, and generated into
`../rls/*.sql` (ADR 089). **Never write or edit `prisma/rls/*.sql`.**

How to protect a new table, every rule in plain words, and the commands:
[`docs/technical/database/adding-a-table.md`](../../../../docs/technical/database/adding-a-table.md).

## Commands

| Command                                                                                                    | Does                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @workspace/api db:security`                                                                 | Generate the SQL from this folder, then apply it to `DATABASE_URL` (what you run after a change)                                                                                                        |
| `pnpm --filter @workspace/api db:generate-security`                                                        | Generate only                                                                                                                                                                                           |
| `pnpm --filter @workspace/api db:check-security`                                                           | Fail when the committed SQL is stale (CI)                                                                                                                                                               |
| `pnpm --filter @workspace/api db:apply-security`                                                           | Apply the committed SQL (run by `db:migrate`, `db:deploy`, `db:push`, `db:reset`). In production it refuses to drop a policy `table-policies.ts` no longer declares unless given `--allow-policy-drops` |
| `pnpm --filter @workspace/api db:security-explain <Table>`                                                 | Who may read and write a table, in plain words                                                                                                                                                          |
| `pnpm --filter @workspace/api db:security-snapshot --out <file> [--compare <file>] [--upgrade-from <ref>]` | Build a fresh database in a throwaway Docker container and record what it enforces                                                                                                                      |
| `pnpm --filter @workspace/api db:security-benchmark [--rows N] [--runs N] [--max-overhead X]`              | Time tenant queries as the superuser and as a member under RLS, in a throwaway container (ADR 093)                                                                                                      |

## Files

The mechanism (rendering, the tenant boundary, the manifest, the apply plan and runner, the row audit, the schema
checks and the `sql` tag) is [`@kit/rls`](../../../../packages/rls/README.md). This folder holds what is this product's:

| File                                          | Holds                                                                                                                                     |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `table-policies.ts`                           | Every table and its policies (rules picked by name), type-checked against the Prisma schema                                               |
| `table-types.ts`                              | `TableName`, `ColumnOf<Table>` and the catalogue/registry types the declarations are checked against                                      |
| `rule-catalogue.ts`                           | `RULE`: every reusable rule with its description (hover it in the editor)                                                                 |
| `capability-access.ts`                        | What each merchant capability's routes do to which tables as the member (the drift test holds it against the policies)                    |
| `explain.ts`                                  | `db:security-explain`'s plain-words report                                                                                                |
| `roles.ts`                                    | The database roles and each role's grants (function grants by typed signature)                                                            |
| `triggers.ts`                                 | The hand-picked triggers                                                                                                                  |
| `tenant-boundaries.ts`                        | Each tenant table's boundary: derived, overridden with a reason, or exempt with a reason                                                  |
| `withheld-privileges.ts`                      | Table privileges `app_runtime` must never hold (append-only, never-deleted tables)                                                        |
| `generator/policy-rules.ts`                   | What each reusable rule checks                                                                                                            |
| `generator/table-specific-rules.ts`           | One-off conditions, each tied to one table                                                                                                |
| `generator/tenant-boundary.ts`                | Each rule's answer to "who can it admit with no tenant bound", and the `app_runtime` boundary options                                     |
| `generator/functions/`                        | The SQL helper and trigger functions (written with the `sql` tag)                                                                         |
| `generator/index.ts`, `generator/manifest.ts` | Binds `@kit/rls`'s renderer and manifest writer to the declarations above                                                                 |
| `manifest-index.ts`                           | Each table's tenancy profile (drift check against the Prisma schema)                                                                      |
| `apply.ts`                                    | Applying the files in order (`@kit/rls`'s plan and runner), with the withheld REVOKEs, the capture and row-audit triggers, and the checks |
| `data-change-capture.ts`                      | The capture triggers, planned against the live catalog at apply time                                                                      |

The generated files, in apply order: `01-roles.sql`, `02-functions.sql`, `03-triggers.sql`, `04-policies.sql`,
`05-grants.sql`.

## Do not patch `migrations/*/migration.sql` for security

Prisma regenerates table SQL only. Security lives here and is applied by `db:apply-security`, chained after migrate,
deploy, reset and push.
