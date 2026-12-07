---
"@kit/social-sign-in": minor
---

Introduce social sign-in.

- `@kit/social-sign-in`: a generic OAuth 2.0 / OpenID Connect engine (PKCE S256, `state`, a browser binding secret against login CSRF, a nonce, ID tokens verified against each provider's JWKS with `effect/jose`, the key set cached an hour and refetched for an unknown key at most once a minute), sign-in APIs for Google (hosted-domain check), Apple (form-post answers, an ES256 client secret), Microsoft (tenant-bound issuer, `xms_edov`), GitHub (verified email from `/user/emails`) and Facebook (`appsecret_proof`, email never trusted), the `SocialSignInClient` Promise façade, the `SocialSignInAttempt` (ten minutes, single use by compare-and-set) and `SocialIdentity` entities with their repository ports, `mayLinkByEmail` (decision A2: both sides verified the email), the `SocialIdentity` and `SocialSignInAttempt` model fragment, their row-level security declarations, seed builders and the browser-safe `/contracts`.

The product (not versioned here):

- `@workspace/shared`: the `/auth/social/*` contracts (providers, start, return, complete, link, identities, unlink), `SOCIAL_PROVIDER_NAMES`, `SocialBindingSchema`, `SOCIAL_CALLBACK_PATH`, `"SOCIAL"` as a first factor, eight `SOCIAL*` sign-in methods and `APP_LINKS.auth.socialCallback`.
- `@workspace/api-client`: the procedures, plus admin and merchant sign-in variants that send their client type.
- `@workspace/client`: "Continue with …" buttons on the shared sign-in form, `socialCallback`/`socialLinkedPath` so `/auth/social/callback` pages finish on load, and the Linked accounts section of the security settings.
