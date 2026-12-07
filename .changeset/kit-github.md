---
"@kit/github": minor
---

New kit `@kit/github` (8-10): GitHub's API constants, the zod wire schema of every REST and GraphQL answer read, the GraphQL documents (fixed ones, plus `createPullRequestQueries(limits)` for the documents whose page sizes a product sets), and `GithubResponseCache` — fresh, single-flight, stale-on-failure reads with prefix invalidation, over a clock, a log and a product-supplied `isTransientFailure` rule. The HTTP transport, the mappers to a product's contract and its error classes stay in the product.
