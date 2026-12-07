---
title: Social sign-in
description: Signing in with Google, Apple, Microsoft, GitHub or Facebook (@kit/social-sign-in) — the flow on web, admin, merchant and the phone, linking and unlinking from the security settings, what is stored, the account-linking rule, the attack surface and how it joins the second factor and login verification.
order: 57
author: Platform Team
category: Security
date: 1796428800000
lastUpdated: 1796428800000
editedAt: 1796428800000
coverImage: /images/covers/technical/security/social-sign-in.webp
tags:
  - security
  - auth
  - social-sign-in
  - oauth
  - mobile
---

# Social sign-in

A person signs in with an account they already have at a provider: Google, Apple, Microsoft, GitHub or Facebook. The
provider proves who they are there; that proof is the **first factor**, standing in for the password. Everything after
it is exactly as after a password: a second factor if the account has one, then the new-device code if login
verification asks.

A provider account must be **linked** to an account here first. Nobody is signed up by a provider: an identity nobody
has linked signs in only when the account with the same email exists and **both** sides verified that email (decision
A2, `mayLinkByEmail`); it is then linked as it signs in. Otherwise the person signs in another way and links the
provider from the security settings.

| Step | Web, admin, merchant | Phone |
|---|---|---|
| Choose | "Continue with Google" (one button per configured provider) under the sign-in form | The same buttons on the sign-in screen |
| Prove | The provider's page, in this tab | The provider's page, in the browser |
| Return | `/auth/social/callback?state=&code=` finishes on load | The deep link `<scheme>://auth/social/callback` opens the callback screen |
| Then | A second factor if the account has one, then the new-device code if login verification asks | The same |
| Link | Security settings → Linked accounts → a provider; back to the settings when done | Not on the phone (link on the web) |

A deployment shows a provider's button only when its credentials are configured; with none configured, no button and
no linked-accounts section appear.

## API

| Route | Who | Body | Answer |
|---|---|---|---|
| `GET /auth/social/providers` | Anyone | — | `{ providers }`, in button order |
| `POST /auth/social/start` | Anyone (`login` rate limit) | `{ provider, returnUrl? }` | `{ authorizationUrl, binding }` |
| `GET` / `POST /auth/social/return` | The provider (Apple posts a form) | `state`, `code` or `error` | `303` to the attempt's return URL with `state` and `code` (or `error`); an unknown state goes to the web app's callback with `error=expired` |
| `POST /auth/social/complete` | Anyone (`login` rate limit) | `{ state, code, binding }` | What `POST /auth/login` answers: a session, a second-factor challenge, or a pending new-device verification |
| `POST /auth/social/link/start` | The signed-in account | `{ provider, returnUrl? }` | `{ authorizationUrl, binding }` |
| `POST /auth/social/link/complete` | The signed-in account | `{ state, code, binding }` | The linked account |
| `GET /auth/social/identities` | The signed-in account | — | `{ identities }`: provider, what it last reported, when linked and last used |
| `DELETE /auth/social/identities/:identityId` | The signed-in account | — | A message; the identity is soft-deleted |

The provider redirects to **one** URI, the API's `/api/v1/auth/social/return`, which is the only one to register at each
provider. `X-Client-Type` works as for the password: `admin` and `merchant` apply their sign-in gates and return to
their own callback page; `mobile` names its deep link in `returnUrl` and receives tokens in the body. A browser app's
`returnUrl` is ignored (the API never redirects anywhere it did not choose).

| Answer | When |
|---|---|
| `401 UNAUTHORIZED` | The state or binding does not match, the attempt expired or was used, or the provider refused the code or token (one message whatever the reason) |
| `401 UNAUTHORIZED`, "not linked" | The provider account is linked to nobody and may not link itself; the message points to the security settings |
| `409` | Linking a provider account another account already has |
| `400` | A phone's return URL with a scheme that is not allowed |
| `403` | Linking while impersonating |
| `404` | A provider this deployment has not configured, or an identity that is not the caller's |
| `502 SOCIAL_PROVIDER_UNREACHABLE` | The provider could not be reached |

## What is stored

Two tables from the `@kit/social-sign-in/prisma` fragment:

| Table | Column | Holds | Why |
|---|---|---|---|
| `SocialSignInAttempt` | `stateDigest` | SHA-256 of the 256-bit `state` | Looked up by; unique |
| | `bindingDigest` | SHA-256 of the binding the starting browser keeps | A code delivered to another browser completes nothing (login CSRF) |
| | `codeVerifier` | The PKCE S256 verifier | Proves to the provider that the code's requester is completing it |
| | `nonce` | Bound into the ID token | A token minted for another sign-in is refused |
| | `purpose`, `userId`, `returnUrl` | `SIGN_IN` or `LINK` (with the account), where to return | |
| | `expiresAt`, `usedAt` | Ten minutes; consumed by compare-and-set | One completion per attempt |
| `SocialIdentity` | `provider`, `subject` | The provider's stable account id | Unique among live rows (`isDeleted = false`), so an unlinked identity can be linked again |
| | `email`, `emailVerified`, `displayName`, `pictureUrl` | What the provider last reported | Shown in the settings; never used to find the account after linking |
| | `linkedAt`, `lastSignInAt` | When | Shown in the settings |

The hourly identity cron soft-deletes attempts a day after they expired or were used. Erasing an account deletes both.
Row-level security: identities are the owner's or a system operation's; attempts only a system operation's
(`auth.social.start`, `auth.social.return`, `auth.social.complete`, `maintenance.social_sign_in_cleanup`). The attempt's
secrets are masked in the data-change log.

## Security

| Threat | Answer |
|---|---|
| Login CSRF (an attacker's code completed in the victim's browser) | The binding: only the browser (or app run) that started the attempt holds it; web keeps it in this tab's session storage, the phone in memory |
| A stolen or intercepted code | PKCE S256; the code is useless without the verifier, which never leaves the API |
| A replayed or swapped ID token | Signature against the provider's JWKS, issuer, audience, expiry and the attempt's nonce; Microsoft's issuer must match the token's tenant |
| Account takeover through a provider email | `mayLinkByEmail`: both the provider and the account must have verified the email; Facebook's email never counts as verified, Microsoft's only with `xms_edov` |
| Two tabs completing one attempt | Consumed by compare-and-set in its own transaction (e2e: `social-sign-in.e2e-spec.ts`) |
| The provider slow or down while the database waits | The provider is called outside any transaction; a timeout is `502`, not a held connection |
| An open redirect through the return | Browsers return only to their app's callback page; a phone only to an allowed scheme ending in `auth/social/callback` (`exp` only outside production) |
| A locked, deactivated or erased account | Refused at completion, as for a password |
| A stolen provider account | The second factor still applies; the session records `SOCIAL_TOTP` and so on, so the device list says how it signed in |

The second-factor challenge carries `firstFactor: "SOCIAL"` in its signed reference, so a session completed after a
provider is `SOCIAL_TOTP`, `SOCIAL_BACKUP_CODE` or `SOCIAL_PASSKEY` (each with a `_NEW_DEVICE_CODE` variant).

## Configuration

| Variable | Provider |
|---|---|
| `SOCIAL_GOOGLE_CLIENT_ID`, `SOCIAL_GOOGLE_CLIENT_SECRET`, `SOCIAL_GOOGLE_HOSTED_DOMAIN` (optional) | Google |
| `SOCIAL_APPLE_CLIENT_ID`, `SOCIAL_APPLE_TEAM_ID`, `SOCIAL_APPLE_KEY_ID`, `SOCIAL_APPLE_PRIVATE_KEY` | Apple (the client secret is signed by the API) |
| `SOCIAL_MICROSOFT_CLIENT_ID`, `SOCIAL_MICROSOFT_CLIENT_SECRET`, `SOCIAL_MICROSOFT_TENANT` | Microsoft |
| `SOCIAL_GITHUB_CLIENT_ID`, `SOCIAL_GITHUB_CLIENT_SECRET` | GitHub |
| `SOCIAL_FACEBOOK_APP_ID`, `SOCIAL_FACEBOOK_APP_SECRET` | Facebook |
| `SOCIAL_SIGN_IN_MOBILE_SCHEMES` | The phone's allowed deep-link schemes (default `starter`, plus `exp` outside production) |

A provider is on when its whole group is set; a partial group stops the API at boot with the missing names, and so
does `exp` in `SOCIAL_SIGN_IN_MOBILE_SCHEMES` in production. Register
`<API_URL>/api/v1/auth/social/return` as the redirect URI at every provider.

## Dos and don'ts

- Do test against scripted HTTP: the kit's suites sign real tokens with throwaway keys; never call a provider from a test.
- Do keep the attempt's lifetime short: it covers one trip to the provider and back.
- Don't create accounts from a provider: linking is the only way in, so a provider cannot mint accounts here.
- Don't trust the provider's email after linking: the identity is found by `(provider, subject)` only.
- Don't log the state, binding, code, verifier or nonce; only the events (`social.sign_in.rejected`,
  `social.sign_in.not_linked`, `social.identity.linked`, `social.identity.linked_by_email`, `social.identity.unlinked`)
  with the provider and account.
