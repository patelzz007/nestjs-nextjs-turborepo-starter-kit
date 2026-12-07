# `@kit/privacy`

A person's rights over their data. **"Delete my account"**: the request (by the person with their password, or by support with a reason), refused while anything blocks it, a 30-day grace period during which it can be cancelled, then the daily run that masks the person in kept records, lets every module erase its own rows, turns the account into the tombstone and marks the request completed (every step idempotent). **"Download my data"**: every registered exporter's section, audited before anything leaves the server, as one streamed ZIP with a `manifest.json`. Both run over `@kit/personal-data`'s registries, so this package imports no module of the product.

| | |
|---|---|
| **Runtime** | Node (the root entry); `./contracts` is platform-neutral |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/privacy` | `AccountErasureService` (generic over the product's system-operation names), the `AccountErasureStore` port, `AccountErasureGateway` / `AccountErasureSubject` (what erasure needs from the module that owns accounts), `exportPersonalData`, the archive and audit ports, `ZipPersonalDataArchive`, and the table's security declarations (`ACCOUNT_ERASURE_POLICIES`, `ACCOUNT_ERASURE_WITHHELD_PRIVILEGES`, `PRIVACY_OPERATIONS`, `ERASURE_DATABASE_ROLE`) |
| `@kit/privacy/contracts` | Zod schemas only (erasure request, response and status; the export manifest and section names). The product picks the routes |
| `@kit/privacy/prisma` | The model fragment: `AccountErasure` and `AccountErasureStatus` |

## What the product supplies

| Piece | Why it is the product's |
|---|---|
| The `AccountErasureStore` over its database | One Prisma client and one unit of work belong to the application (R3) |
| The account gateway (password check, email, end sessions, tombstone) | The product owns accounts |
| `maskInKeptRecords` (for example a database function that masks audit copies) | Which kept records hold copies of a person is the product's |
| Who may ask on someone's behalf, and the routes | Authorization and the API surface are the product's |
| A logger (`ErasureFailureLog`; a NestJS `Logger` fits) | |

## Required models

`AccountErasure` (this package's fragment). It holds plain user ids, no foreign keys to the product's tables. Include it in `schema.prisma` with `// @fragment @kit/privacy`; `db:schema` merges it. Spread `ACCOUNT_ERASURE_POLICIES` and `ACCOUNT_ERASURE_WITHHELD_PRIVILEGES` into the row-level security declarations under `AccountErasure`, and declare the two `PRIVACY_OPERATIONS` system operations and the `app_erasure` role (R5).

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Database and HTTP end-to-end tests stay in the application that uses the package.
