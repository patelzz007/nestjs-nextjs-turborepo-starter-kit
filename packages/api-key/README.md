# `@kit/api-key`

API keys for machine callers (point-of-sale tills, integrations). It covers issuing a key, reading the key a request presents, and authenticating it. It does not decide what a key is bound to (tenant, store, terminal), where keys are stored, or what an HTTP error looks like.

| | |
|---|---|
| **Runtime** | Node (`node:crypto`) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Export | What it does |
|---|---|
| `issueApiKey({ plaintextPrefix, displayPrefixLength, secret? })` | A new key: `plaintext` (show once), `hash` (store), `prefix` (show in lists) |
| `hashApiKey(plaintext)` | Lowercase hex SHA-256 — what a lookup compares |
| `randomApiKeySecret()` | 128 random bytes, base64 |
| `extractApiKey({ authorization, apiKeyHeader })` | The key from `Authorization: Bearer`, else `X-API-Key` |
| `isJwtShapedToken(token)` | Tells a JWT bearer from a key |
| `authenticateApiKey(headers, verifiers, allowedScopes)` | `none` / `invalid` / `scope_forbidden` / `authenticated` |
| `ApiKeyVerifier<TContext>` | The port a product implements: `verify(plaintext)` → its context or null |

## Binding it

```ts
const outcome = await authenticateApiKey({ authorization: req.headers.authorization, apiKeyHeader: req.headers["x-api-key"] }, [merchantKeys], ["INTEGRATION"]);
switch (outcome.kind) {
	case "none": return true; // leave it to session / JWT auth
	case "invalid": throw new UnauthorizedException(...);
	case "scope_forbidden": throw new ForbiddenException(...);
	case "authenticated": attach(outcome.context);
}
```

A key is a long random secret, so a plain SHA-256 is enough to store it (no slow password hash). Look a key up by its hash, never by its plaintext.

## Options

The key format and the allowed scopes are passed in by the caller. The package never reads `process.env`.

## Required models

None. A product stores `hash` and `prefix` in its own key table.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
