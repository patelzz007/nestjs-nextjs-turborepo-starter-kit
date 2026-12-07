---
"@kit/api-client": minor
---

Introduce `@kit/api-client`: the product-free engine of an API client, and the browser's half of redirect and passkey sign-ins.

- Refresh policy: `createRefreshCooldown` (skip refreshes for a while after a transient failure) and `createSingleFlightRefresh` (concurrent 401s share one refresh), around any `RefreshCall` resolving `ok` / `expired` / `transient`.
- `createTransientFailureBreaker`: a per-key cooldown plus a whole-API circuit, for one client session or a server proxy's many.
- The `TokenProvider<TTokens>` port and `tokenProviderSchema<TTokens>()` (accepts class instances untouched).
- Response contract parsing: `parseResponseText` / `parseResponseContract` and the typed `ApiResponseContractError` (paths and messages, never the body).
- `./auth`: `singleQueryParam`, `oauthCallbackFrom`, `oauthStateOf`, `oauthCallbackOutcome` (refusal reasons, product error codes as options) and `PendingAttemptStore` over an injected storage.
- `./passkeys`: the WebAuthn browser ceremony over `@kit/passkeys/contracts` (`createPasskeyCredential`, `getPasskeyAssertion`, `passkeysSupported`, `passkeyBrowserFailureOf`); `@simplewebauthn/browser` is an optional peer.
