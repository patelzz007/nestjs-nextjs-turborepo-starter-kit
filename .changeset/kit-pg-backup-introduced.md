---
"@kit/pg-backup": minor
---

Introduce `@kit/pg-backup`: full PostgreSQL dumps with a dedicated login. `PgDump` runs the installed `pg_dump` when it is at least the server's major version, otherwise the configured image through Docker, with the connection in `PG*` variables (never on the command line); `pgEnvironment`, the version parsers and a one-off `pgConnection` for any backup tool (e.g. a restore drill).
