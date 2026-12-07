# `@kit/api-client`

The product-free engine of an API client, and the browser's half of the sign-ins a product would otherwise rewrite.
A product keeps its own router, transports and endpoints (this repository: `@workspace/api-client`) and composes
them with what is here:

- **When a session refresh runs** — `createRefreshCooldown` (after a transient failure, skip refreshes for a while
  instead of hammering a dead API) and `createSingleFlightRefresh` (concurrent 401s share one refresh, so a single-use
  refresh token is spent once), around any `RefreshCall` that resolves `ok` / `expired` / `transient`.
- **Whether the API is down** — `createTransientFailureBreaker`: a per-key cooldown plus a whole-API circuit, for a
  client (one key) or a server proxy refreshing for many sessions (one key per session).
- **Where tokens live** — the `TokenProvider<TTokens>` port and `tokenProviderSchema<TTokens>()`, which accepts any
  implementation (class or object) without unwrapping it.
- **Whether a response is what the contract says** — `parseResponseText` / `parseResponseContract` and the typed
  `ApiResponseContractError` (paths and messages only, never the body).
- **Redirect sign-ins** (`./auth`) — `singleQueryParam`, `oauthCallbackFrom`, `oauthStateOf`, `oauthCallbackOutcome`
  and `PendingAttemptStore` (keep a tab's attempt under its `state`, take it back once).
- **Passkeys in the browser** (`./passkeys`) — `createPasskeyCredential`, `getPasskeyAssertion`, `passkeysSupported`
  and `passkeyBrowserFailureOf`, speaking `@kit/passkeys/contracts`.

| | |
|---|---|
| **Runtime** | `.` and `./auth`: browsers, React Native, Node. `./passkeys`: browsers only |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | None for `.` and `./auth`. `./passkeys` needs `navigator.credentials` (a browser) |
| **Folder** | `packages/api-client-kit` (the product's `@workspace/api-client` already holds `packages/api-client`) |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/api-client` | `createRefreshCooldown`, `createSingleFlightRefresh`, `REFRESH_TRANSIENT_COOLDOWN_MS`, `RefreshResultSchema`, `RefreshCall`, `RefreshResult`; `createTransientFailureBreaker` + its types; `TokenProvider`, `tokenProviderSchema`, `TOKEN_PROVIDER_SHAPE_MESSAGE`; `parseResponseText`, `parseResponseContract`, `ApiResponseContractError`, `MAX_RESPONSE_CONTRACT_ISSUES`, `ApiResponseContractIssue`, `ResponseContractSource` |
| `@kit/api-client/auth` | `singleQueryParam`, `QueryParams`; `oauthCallbackFrom`, `oauthStateOf`, `oauthCallbackOutcome`, `OAUTH_ACCESS_DENIED` and the callback types; `PendingAttemptStore`, `KeyValueStorage` |
| `@kit/api-client/passkeys` | `createPasskeyCredential`, `getPasskeyAssertion`, `passkeysSupported`, `passkeyBrowserFailureOf`, `PasskeyBrowserFailure`, `creationOptionsJson`, `requestOptionsJson` |

## Getting started

```ts
import { createRefreshCooldown, createSingleFlightRefresh, type RefreshResult } from "@kit/api-client";

// The product's own refresh request (cookie, body token, OAuth grant…), resolved to a verdict.
async function performRefresh(): Promise<RefreshResult> {
	const response = await fetch("/auth/refresh", { method: "POST", credentials: "include" });
	if (response.status === 401 || response.status === 403) return "expired";
	return response.ok ? "ok" : "transient";
}

// Build once per client: the cooldown and the single flight hold state.
const refresh = createSingleFlightRefresh(createRefreshCooldown(performRefresh));
```

```ts
import { oauthCallbackFrom, oauthCallbackOutcome, oauthStateOf, PendingAttemptStore } from "@kit/api-client/auth";

const store = new PendingAttemptStore(AttemptSchema, "social-sign-in:", sessionStorage);
store.remember(oauthStateOf(authorizationUrl), { binding }); // before leaving for the provider

const callback = oauthCallbackFrom(searchParams); // on the callback page
const outcome = callback && oauthCallbackOutcome(callback, { takeAttempt: (state) => store.take(state), expiredErrors: ["expired"] });
// outcome.kind === "complete" → send state, code and outcome.attempt.binding to the API;
// outcome.kind === "refused"  → show your message for outcome.reason.
```

## Options

Passed in by the caller, validated by zod (R7). The package never reads `process.env`, `window` or storage on its own:
the storage of `PendingAttemptStore` and the token store are injected.

## Required models

None.

## Design

Every function and class carries its OOP / SOLID note (`workspace/require-design-doc`, decision E7). In short:
Decorator (the refresh wrappers keep the `RefreshCall` contract), Factory (breaker, schemas), Adapter (passkey options
and the product's wording on top of the kit's reasons), DIP throughout (storage, clock, token store and the refresh
itself are injected), ISP (three entries, so a client without passkeys never loads the browser library).

## Tests

Unit tests in `__tests__/` beside the code, 100% on all four coverage metrics (R11). `pnpm --filter @kit/api-client test | lint | typecheck`.
