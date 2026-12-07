# `@workspace/api-client`

The one API client of every frontend — the three Next.js apps and the Expo mobile app. It owns the
typed router built from the `@workspace/shared` contracts, `fetch` with zod validation of every
input and response, the mapping of the standard error envelope to typed errors, and the two session
transports: **cookies** for the browser client types (`web`, `admin`, `merchant`) and **body
tokens** for `mobile` (Bearer access token, refresh token in the request body,
[ADR 029](../../docs/adr/029-mobile-client-body-token-transport.md)). It runs in browsers, in the
Next.js server and in React Native, so it uses nothing but `fetch`, `URL`, `FormData` and
`AbortSignal`.

## Entry points

| Import | Contents | May depend on |
| --- | --- | --- |
| `@workspace/api-client` | `createApiClientContext`, `apiRouter` (built from the contract by `routerFromContract`) + `defineQuery` / `defineMutation`, `createCaller`, `fetchQuery` / `fetchMutation`, `fetchBodyTokenLifecycleMutation` (mobile sign out / sign out everywhere), `createPosCaller` / `posRouter` (a POS till's calls, authorized by its terminal API key — never a session), `ApiError` / `UpgradeRequiredError`, `TokenProvider` (the kit's port bound to `BodyTokenPair`) and the transport types | `@kit/api-client`, `@workspace/shared`, `zod` |
| `@workspace/api-client/react` | `buildClientRouter`, `createQueryProcedure`, `createMutationProcedure`, `createProcedureForDef` — TanStack Query hooks over the router | the core, `react`, `@tanstack/react-query` (optional peers) |
| `@workspace/api-client/testing` | fetch stubs (`jsonResponse`, `headersOf`, `firstFetchCall`, …) and `MemoryTokenProvider` — **test suites only** | the core, `vitest` types |

Runtimes: browser ✅, Next.js server ✅, React Native ✅, Node backends ❌ (lint forbids
`apps/api` and the workers from importing it; share contracts through `@workspace/shared`).

The product-free engine is [`@kit/api-client`](../api-client-kit/README.md) (plan 5.1): the refresh
cooldown and single flight (`createRefreshCooldown`, `createSingleFlightRefresh`, `RefreshResult`), the
transient-failure breaker, the generic token store port and response contract parsing
(`parseResponseText`, `ApiResponseContractError`). This package builds on it and does **not**
re-export it — import those from `@kit/api-client` directly.

## Structure

```
src/
  index.ts                 core entry
  config.ts                injected config: zod schema, createApiClientContext, InvalidApiClientConfigError
  transport.ts             cookie / token request transports; the token session end
  token-provider.ts        TokenProvider = the kit's port bound to BodyTokenPair
  request.ts               procedure callers, fetch + validation, the 401 pipeline (withSessionRefresh)
  refresh.ts               the body-token refresh request (the cooldown and single flight are the kit's)
  router.ts                apiRouter = routerFromContract(apiContract, overrides): the cache scopes and the
                           few routes no app calls; re-exports the three files below (plan F-01)
  router-model.ts          QueryDef / MutationDef, defineQuery / defineMutation, the router walker
  router-from-contract.ts  routerFromContract, omitFromRouter, pathKeyOf, assertRouterFromContract
  router-request.ts        resolveRequest: the one input → URL (+ body) serializer
  pos.ts                   posRouter + createPosCaller: pair, validate and checkout with X-API-Key / X-Terminal-Id
  errors.ts                ApiError, UpgradeRequiredError (426), SessionRefreshUnavailableError, readErrorPayload
  http.ts                  URL and header building (X-Client-Type, X-App-Version, Authorization — the
                           client type, app version and header names are the shared ones)
  body-token-contract.ts   the stored token pair + refresh envelope, derived from the shared API contract
                           (RefreshTokenBodySchema / RefreshMobileResponseSchema / BodyTokenFieldsSchema)
  react/                   "./react" entry
  testing/                 "./testing" entry
```

## Getting started

Build the context **once** per app (it holds the single-flight refresh) and pass it to the callers
or hooks.

```ts
// Mobile (token transport) — the app resolves the address and backs the provider with expo-secure-store.
const context = createApiClientContext({
	baseUrl: apiBaseUrl,
	clientType: "mobile",
	transport: { kind: "token", tokenProvider: secureStoreTokenProvider },
	appVersion: nativeApplicationVersion, // semantic version, sent as X-App-Version (ADR 033)
	headers: deviceHeaders, // static headers for every request, refresh included (percent-encoded device model / name)
	onSessionExpired: () => router.replace("/sign-in"),
});
// Sign out (the refresh token in the body, outside the 401 pipeline — ADR 029):
await fetchBodyTokenLifecycleMutation(context, apiRouter.auth.logout);
const api = buildClientRouter(apiRouter, context); // from "@workspace/api-client/react"
const { data } = api.auth.me.useQuery(undefined);
```

```ts
// Web (cookie transport) — what @workspace/client's useApi does for you.
const context = createApiClientContext({
	baseUrl: API_BASE_URL,
	clientType: "merchant",
	transport: { kind: "cookie", refreshSession: refreshOnce },
	onSessionExpired: handleUnauthorized,
});
```

```ts
// A POS till (the mobile app's till mode): its calls carry the terminal's API key, NEVER the
// person's session — the API reads `Authorization: Bearer` as the key first, so the session's
// token there would be refused. `null` credentials before pairing.
const pairing = createPosCaller(context, null);
const paired = await pairing.pairTerminal.mutate({ pairingCode: "ABCD2345" });
const till = createPosCaller(context, { apiKey: paired.data.apiKey, terminalId: paired.data.terminalId });
const preview = await till.validate.mutate({ token: scannedQrPayload });
```

A wrong config (mobile on the cookie transport, a browser type with an app version, a missing app
version, a malformed URL, a provider without its four methods) throws `InvalidApiClientConfigError`
when the context is built. A 426 surfaces as `UpgradeRequiredError`; the full token-transport flow
(single-flight refresh, retry once, session end) is in
[`docs/technical/security/token-refresh.md`](../../docs/technical/security/token-refresh.md#13-token-transport-the-mobile-app).

Commands: `pnpm --filter @workspace/api-client test | lint | typecheck | build`.

The web apps keep importing the moved code from `@workspace/client/lib/api/api-request` and
`@workspace/client/lib/api/endpoints`, which re-export this package.

## Key conventions

- Never read the environment here; inject it ([`docs/technical/mobile/mobile-app.md` §6.3](../../docs/technical/mobile/mobile-app.md#63-configuration-is-injected-never-read-from-the-environment)).
- Keep the core framework-free and runtime-neutral; lint enforces it
  ([`docs/technical/tooling/oxlint.md` §3.1](../../docs/technical/tooling/oxlint.md#31-import-boundaries)).
- Contracts come from `@workspace/shared`; never re-declare a request or response shape
  ([`rules/05`](../../rules/05-contracts-zod-api.md), [ADR 022](../../docs/adr/022-response-contracts.md)).
- Query keys come from the router defs (`def.queryKey(input)` / `def.scopeKey(scope)`), never a
  hand-typed array ([`rules/06`](../../rules/06-tanstack-state-forms-tables.md)).
- Package placement and dependency direction: [`rules/01`](../../rules/01-repository-architecture.md).

## Environment variables

None. Every value is injected through `createApiClientContext`.
