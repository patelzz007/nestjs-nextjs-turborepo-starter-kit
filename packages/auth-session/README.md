# `@kit/auth-session`

The session layer's building blocks: typed JWT signing and verification (one HS256 codec per token kind, claims
validated by Zod), the revocation verdict of an access token, and token-lifetime parsing. The session store (refresh
token rows, rotation, device list) stays in the product; one-time secrets and refresh-token digests are
[`@kit/encryption`](../encryption/README.md)'s.

|                         |                                                                        |
| ----------------------- | ---------------------------------------------------------------------- |
| **Runtime**             | Node                                                                   |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)           |
| **Dependencies**        | `jsonwebtoken`, `zod`                                                  |
| **Forbidden consumers** | Browser and mobile code (server-only; listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Use

```ts
const AccessClaimsSchema = z.object({ sub: z.string(), tokenVersion: z.number().int(), sid: z.string().optional() });
const access = new JwtCodec(AccessClaimsSchema, config.jwtAccessSecret);

const token = await access.sign({ sub: user.id, tokenVersion: user.tokenVersion, sid: session.id }, expiryToSeconds("15m"));

const result = await access.verify(token);
switch (result.kind) {
	case "valid": /* result.payload is typed by the schema */ break;
	case "expired": /* 401, the client refreshes */ break;
	case "invalid": /* 401; result.cause is "signature" or "claims" (log a claims misfit: it is a server bug) */ break;
}

const verdict = tokenRevocationOf(accountState, { tokenVersion: result.payload.tokenVersion, sessionId: result.payload.sid });
// "valid" | "account-deleted" | "account-inactive" | "token-version-mismatch" | "session-revoked"
```

| Export | What it is |
| --- | --- |
| `JwtCodec` | `sign(claims, expiresInSeconds)` adds `iat`/`exp`; `verify(token)` answers a `JwtVerification`, never throws |
| `JwtVerification` | `{ kind: "valid", payload }`, `{ kind: "expired" }`, or `{ kind: "invalid", cause, reason }` |
| `SIGNATURE_OR_FORMAT_FAILED` | The one generic reason for a bad signature or a malformed token (no oracle for attackers) |
| `tokenRevocationOf`, `AccountTokenState`, `TokenRevocationVerdict` | The revocation decision, in the order deleted → inactive → version → session |
| `revokedSessionLookbackMs`, `REVOKED_SESSION_LOOKBACK_MARGIN_MS` | How far back revoked sessions matter: the access lifetime plus 60 s for clock skew |
| `expiryToMilliseconds`, `expiryToSeconds` | `"30s"`, `"15m"`, `"12h"`, `"7d"`, or a bare number of minutes; anything else throws |

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
