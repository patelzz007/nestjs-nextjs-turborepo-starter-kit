# `@kit/pg-backup`

Full PostgreSQL dumps (`pg_dump --format=custom --no-owner --no-privileges`) taken with the backup's own login.
`PgDump` reads the server's version, then runs the installed `pg_dump` when it is at least that major version, or the
configured PostgreSQL image through Docker otherwise (an older client refuses a newer server). The password never
appears in a process list: the connection goes in `PG*` environment variables (`pgEnvironment`), and Docker receives
them by name only. A local server is reached from the container through `host.docker.internal`.

Where the dump goes (object storage, checksums), when it runs (a queue, a schedule) and how a restore is verified are
the product's.

| | |
|---|---|
| **Runtime** | Node (`node:child_process`); `pg_dump` on the `PATH`, or Docker |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/core`; peers `pg`, `zod` |
| **Forbidden consumers** | Browser bundles and mobile apps |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/pg-backup` | `PgDump` (`availability()`, `versions()`, `dump()` → `{ stream, finished }`), `PgDumpOptions`, `PgDumpAvailability`, `PgDumpVersions`, `RunningDump`; `pgEnvironment(url, hostOverride?)`, `majorOfPgDumpVersion`, `majorOfServerVersionNum`; `pgConnection`, `PgConnect`, `PgConnection`, `PgRow` (one-off connections for any backup tool, e.g. a restore drill) |

## Options

| Option | What it is |
|---|---|
| `url` | The backup login's connection URL, or `null` (dumps unavailable) |
| `unavailableReason` | What to tell the operator when `url` is `null` (which variable to set, which command creates the login) |
| `dockerImage` | The PostgreSQL image used when the installed `pg_dump` is too old (`postgres:18`) |
| `searchPath` | The `PATH` where `pg_dump` and `docker` are looked up |
| `connect` | Optional connection factory (a scripted one in tests) |

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11): fake `pg_dump` / `docker` scripts on a temporary
`PATH` and a scripted connection — no database, no Docker. The application's restore-drill end-to-end test runs the
real tools.
