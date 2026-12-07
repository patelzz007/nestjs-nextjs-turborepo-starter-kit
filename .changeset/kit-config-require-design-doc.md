---
"@kit/config": minor
---

Add the `workspace/require-design-doc` lint rule and the `requireDesignDocConfig` override: every function, class, method, constructor, accessor and module-level function value carries a documentation block naming the OOP / SOLID principle it follows (`**Design:**`), and exported ones also `**How to use:**` and `**Where to use:**`. Packages opt in by composing the override; tests are exempt.
