---
"@kit/feature-flag": minor
---

Add the generic rule engine and the rest of the kit. `RuleEngine` is pure and generic over the product's subject, conditions, rollout units and override levels. It decides a flag (kill switch → overrides → rules with their share → default) or a config (experiment → rules → default), with an explained trace. Also added: `attributesRead`; `./contracts` (rollout schemas and clock helpers, the decision vocabulary); `featureFlagTablePolicies` for the fragment's tables; and the seed builders `experimentSeedRow` and `experimentResultSeedRows`.
