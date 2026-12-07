---
"@kit/seed-coverage": minor
---

Introduce `@kit/seed-coverage`: seed coverage for any Prisma + Postgres product.

- `SeedCoverageAuditor({ catalog, schema, exemptions, minimumRows?, softDeleteColumns })`: empty tables, NULL-only nullable columns, unseeded enum values, short volume tables, schema / client / database drift, and stale exemptions; `isCovered` and `formatSeedCoverageReport`.
- `SeedCoverageExemptionSchema`: four exemption kinds, each with a reviewed written reason.
- `./pg`: `PgSeedCoverageCatalog` (read-only, `row_security = off`), the SQL builders and `parseSeedCoverageConnection`.
