---
"@kit/identity": minor
---

Introduce `@kit/identity`. It holds credential readers, the `ClientTypeResolver`, the request principal (`resolveRequestPrincipal` with its fixed precedence), `FlowTracking` for audited security flows, `RouteAllowlist`, and client info and device labels. In `./nest` it adds the abstract `AccessTokenGuard` (with optional auth and the 401 / 503 split), `RefreshTokenGuard` / `OptionalRefreshTokenGuard`, `RestrictedSessionGuard`, `VerifiedEmailGuard` and `MutationIntentGuard`.
