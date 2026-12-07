---
"@kit/personal-data": minor
---

Introduce `@kit/personal-data`: the generic export and erasure registries every module registers its exporter, eraser and erasure blockers into (`PersonalDataExportRegistry`, `PersonalDataErasureRegistry`), and the row → export-JSON helpers (`rowsToJson`, `epochOrNullJson`). Moved from the API's `platform/application/personal-data`; the subject, the section-name rule, the account gateway and each module's exporter and eraser stay in the application.
