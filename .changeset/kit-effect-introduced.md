---
"@kit/effect": minor
"@kit/config": minor
---

Introduce `@kit/effect`, the shared layer for vendor kits written with Effect 4 (ADR 100): tagged vendor errors and their one mapping to a `DomainError` (`VendorCallFailure`, `VENDOR_*` codes), `withVendorPolicy` (time limit + jittered retries for retryable failures), `sendJson` / `sendWithoutBody` / `withJsonBody` over Effect's HTTP client with Zod-validated answers, `forVendor` / `vendorHttpClientLayer` (base URL, fixed headers, trace propagation off), the `FacadeRuntime` that turns programs into Promises, and `@kit/effect/testing` (a scripted `HttpClient`). `@kit/config` gains `publicEffectPackageConfig`: the public package rules with `never` allowed only as a type argument of a qualified Effect type.
