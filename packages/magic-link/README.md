# `@kit/magic-link`

Passwordless sign-in by email: a single-use link (a 256-bit token, stored only as its SHA-256 digest) with a six-digit
code for signing in on another device (stored only as a password hash, wrong attempts counted), the repository port,
the model fragment, its security declaration, a seed builder and the wire contracts.

|                         |                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------- |
| **Runtime**             | Node (the root entry); any (`@kit/magic-link/contracts`: Zod only)                     |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                           |
| **Dependencies**        | `@kit/encryption` (secrets and digests), `@kit/password` (the code's hasher port), `zod` |
| **Forbidden consumers** | Browser and mobile code may import only `@kit/magic-link/contracts` (`SERVER_ONLY_KIT_PACKAGES`) |

## Use

```ts
const issuer = new MagicLinkIssuer(new BcryptPasswordHasher()); // 15-minute links

// Request: make (and hash) the secrets before the account lookup, so an unknown email costs the same time.
const secrets = await issuer.secrets();
const account = await accounts.findByEmail(email);
if (account?.canSignIn()) {
	await links.expireOpenLinksOf(account.id, now);
	await links.add(issuer.linkFor(secrets, { id: ids.next(), userId: account.id }, now));
	await emails.sendMagicLink(email, secrets.token, secrets.code);
}

// Redeem by link
const link = await links.findUsableByDigest(issuer.digestOf(token), now);
if (link === null || !link.tryConsume(now) || !(await links.saveConsumed(link))) throw new LinkInvalidError();

// Redeem by code
if (!(await issuer.codeMatches(link, code))) await links.recordFailedCode(link.id, now);
```

| Export | What it is |
| --- | --- |
| `MagicLinkIssuer` | `secrets()`, `linkFor(secrets, owner, now)`, `digestOf(token)`, `codeMatches(link, code)`, `ttlMs` |
| `MagicLink` | The entity: `issue`, `rehydrate`, `isUsableAt`, `tryConsume` (a refusal is `false`: the product throws its own error), `isSpentBy` |
| `MagicLinkRepository` | The port the product implements (find by digest, newest of an account, expire, add, compare-and-set consume, count a wrong code, retire) |
| `DEFAULT_MAGIC_LINK_TTL_MS`, `MAX_MAGIC_LINK_CODE_ATTEMPTS` | 15 minutes; five wrong codes |
| `MAGIC_LINK_TOKEN_POLICIES` | The table's row-level security: own rows or a system operation |
| `magicLinkSeedRow` | A seeded row in any state (`open`, `used`, `expired`, `spent`), every column filled; refuses a story the clock contradicts |
| `/contracts` | `MagicLinkTokenSchema`, `MagicLinkCodeSchema`, `MAGIC_LINK_CODE_LENGTH`, `MAGIC_LINK_TOKEN_LENGTH` |
| `/prisma` | The `MagicLinkToken` model fragment |

## Required models and security

Include the fragment with `// @fragment @kit/magic-link`. It needs the product's `model User` with the back-relation
`magicLinkTokens MagicLinkToken[]`. List `MAGIC_LINK_TOKEN_POLICIES` under `MagicLinkToken`; the product's rule
vocabulary must implement `ownerOrSystem` on `userId` (R5).

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Database and HTTP end-to-end tests stay in the
application (`apps/api/e2e/magic-link-sign-in.e2e-spec.ts`).
