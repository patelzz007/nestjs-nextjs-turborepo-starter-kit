---
"@kit/feature-flag": minor
---

Introduce `@kit/feature-flag`, first slice: the stable percentage buckets (`bucketOf`, `isWithinPercentage`, the rollout and experiment seeds, `variantAt`) and the model fragment (`./prisma`) for the catalogue's version, kill switches, revisions, flag groups, exposures and experiments, merged by `db:schema`. The override table and the rollout-unit and decision-source enums stay in the application (they name its users, stores and tenants).
