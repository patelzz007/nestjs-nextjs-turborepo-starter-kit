# `@kit/social-sign-in`

Sign in with Google, Apple, Microsoft, GitHub and Facebook. A generic OAuth 2.0 / OpenID Connect engine (PKCE S256,
`state`, a browser binding secret against login CSRF, a nonce, ID tokens verified against each provider's JWKS with
`effect/jose`), each provider's sign-in API, the sign-in attempt and linked-identity entities with their repository
ports, the account-linking rule, the model fragment, its security declaration, seed builders and the wire contracts.
Effect inside; a Promise façade (`SocialSignInClient`) outside.

|                         |                                                                                                       |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| **Runtime**             | Node (the root entry); any (`@kit/social-sign-in/contracts`: Zod only)                                |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                                          |
| **Dependencies**        | `@kit/core`, `@kit/effect` (the vendor-call base), `@kit/encryption` (secrets and digests); peers `effect`, `@effect/platform-node`, `zod` |
| **Forbidden consumers** | Browser and mobile code may import only `@kit/social-sign-in/contracts` (`SERVER_ONLY_KIT_PACKAGES`)  |

## Use

```ts
const social = new SocialSignInClient({
	google: { clientId, clientSecret, hostedDomain: "example.com" }, // hostedDomain is optional
	apple: { clientId, teamId, keyId, privateKey }, // the client secret is an ES256 JWT the kit signs
	github: { clientId, clientSecret },
});
social.configured; // ["GOOGLE", "GITHUB", "APPLE"]: only providers with options

// Start: secrets first (state, binding and their digests, the PKCE pair, a nonce), the attempt stored, then the URL.
const secrets = socialSignInSecrets();
const { stateDigest, bindingDigest, codeVerifier, nonce } = secrets;
await attempts.add(SocialSignInAttempt.start({ id, provider: "GOOGLE", purpose: "SIGN_IN", userId: null, returnUrl, stateDigest, bindingDigest, codeVerifier, nonce }, now));
const url = social.authorizationUrl("GOOGLE", { redirectUri, state: secrets.state, codeChallenge: secrets.codeChallenge, nonce });
// Answer { authorizationUrl: url, binding: secrets.binding }; the browser keeps the binding.

// Complete: consume the attempt (compare-and-set), call the provider OUTSIDE any transaction, then find or link.
const attempt = await attempts.findByStateDigest(tokenDigest(state));
if (attempt === null || !attempt.tryConsume(binding, now) || !(await attempts.saveConsumed(attempt))) throw new InvalidError();
const { provider, codeVerifier: verifier, nonce: expectedNonce } = attempt.snapshot;
const profile = await social.profile(provider, { code, codeVerifier: verifier, redirectUri, nonce: expectedNonce });
const linked = await identities.findByProviderSubject(profile.provider, profile.subject);
if (linked === null && mayLinkByEmail(profile, account)) await identities.add(SocialIdentity.link({ id, userId: account.id, profile }, now));

await social.dispose(); // on shutdown
```

A refused code, a token that fails verification or a provider-side error rejects with `SocialSignInRejected`
(code `SOCIAL_SIGN_IN_REJECTED`); a provider that cannot be reached rejects with the vendor-call failure, so the
product can answer 401 for one and 502 for the other.

| Export | What it is |
| --- | --- |
| `SocialSignInClient` | The façade: `configured`, `authorizationUrl`, `profile`, `provider`, `run` (an Effect program), `dispose` |
| `GoogleSignIn`, `AppleSignIn`, `MicrosoftSignIn`, `GitHubSignIn`, `FacebookSignIn` | Each provider's API (options schemas `…SignInOptionsSchema`) |
| `OidcSignInApi` | The Template Method base of the OpenID Connect providers: discovery-free endpoints, the code exchange, the ID-token check |
| `IdTokenVerifier`, `JwksKeySource` | ID-token verification; the key set is cached an hour and refetched for an unknown `kid` at most once a minute |
| `SocialSignInAttempt` | One start: `start`, `rehydrate`, `isUsableAt`, `isBoundTo`, `tryConsume(binding, now)`; ten minutes (`DEFAULT_SOCIAL_SIGN_IN_TTL_MS`) |
| `SocialIdentity` | A linked provider account: `link`, `rehydrate`, `recordSignIn` |
| `mayLinkByEmail` | Decision A2: an unlinked identity links itself to the account with the same email only when **both** verified it |
| `SocialSignInAttemptRepository`, `SocialIdentityRepository` | The ports the product implements |
| `pkcePair`, `pkceChallengeOf`, `socialSignInSecrets` | PKCE S256 and the attempt's secrets |
| `SOCIAL_IDENTITY_POLICIES`, `SOCIAL_SIGN_IN_ATTEMPT_POLICIES` | Row-level security: identities are the owner's or a system operation's; attempts a system operation's only |
| `socialIdentitySeedRow`, `socialSignInAttemptSeedRow` | Seeded rows, every column filled |
| `/contracts` | `SocialProviderSchema`, `SOCIAL_PROVIDERS`, `SocialSignInPurposeSchema`, `SocialStateSchema`, `SocialBindingSchema`, `SocialAuthorizationCodeSchema`, `SocialProviderReturnSchema` |
| `/prisma` | The `SocialIdentity` and `SocialSignInAttempt` model fragment |

## Provider differences the kit absorbs

| Provider | Kind | Notes |
| --- | --- | --- |
| Google | OpenID Connect | `hostedDomain` restricts to one Workspace domain (checked on the token's `hd`, not only asked for) |
| Microsoft | OpenID Connect | The issuer must match the token's `tid`; the email counts as verified only with `xms_edov` |
| Apple | OpenID Connect | Answers by form POST; booleans arrive as `true` or `"true"`; the client secret is a short-lived ES256 JWT |
| GitHub | OAuth 2.0 | No ID token; a refused code is HTTP 200 with `error`; the email comes from `/user/emails` (primary and verified) |
| Facebook | OAuth 2.0 | Calls carry `appsecret_proof`; the email is never treated as verified |

## Required models and security

Include the fragment with `// @fragment @kit/social-sign-in`. It needs the product's `model User` with the
back-relations `socialIdentities SocialIdentity[]` and `socialSignInAttempts SocialSignInAttempt[]`. List
`SOCIAL_IDENTITY_POLICIES` under `SocialIdentity` and `SOCIAL_SIGN_IN_ATTEMPT_POLICIES` under `SocialSignInAttempt`; the
product's rule vocabulary must implement `ownerOrSystem` on `userId` and `system` (R5).

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Providers are exercised against scripted HTTP with
real signed tokens; no provider is ever called. Database and HTTP end-to-end tests stay in the application
(`apps/api/e2e/social-sign-in.e2e-spec.ts`).
