---
"@kit/config": minor
---

The public package presets (`publicPackageConfig`, `publicNestjsPackageConfig`, `publicEffectPackageConfig`) now compose `requireDesignDocConfig`: every function, class, method, constructor and accessor in a kit's source needs its documentation block (`**Design:**`, and for exported ones `**How to use:**` / `**Where to use:**`) without the package opting in. Every kit was documented first (D-01), so no kit's lint result changes; a kit that composed the override itself can drop it (composing it twice changes nothing).
