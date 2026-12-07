---
title: Magic-link sign-in
description: Signing in without a password through an emailed single-use link or its six-digit code (@kit/magic-link) — the flow on web, admin, merchant and the phone, what is stored, the attack surface and its limits, and how it joins the second factor and login verification.
order: 57
author: Platform Team
category: Security
date: 1796342400000
lastUpdated: 1796342400000
editedAt: 1796342400000
coverImage: /images/covers/technical/security/magic-link.webp
tags:
  - security
  - auth
  - magic-link
  - mobile
---

# Magic-link sign-in

A person who prefers not to type a password asks for a sign-in email. It carries a **link** (open it on the device
signing in) and a **six-digit code** (type it on another device, such as the phone app). Either proves the person
reads the account's mailbox: the **first factor**, standing in for the password. Everything after it is exactly as
after a password.

| Step | Web, admin, merchant | Phone |
|---|---|---|
| Ask | "Email me a sign-in link" under the sign-in form | "Email me a sign-in code" on the sign-in screen |
| Prove | Open the link: `/auth/magic-link?token=…` signs in on load; or type the code | Type the code (the link opens the web app) |
| Then | A second factor if the account has one, then the new-device code if login verification asks | The same |

## API

| Route | Body | Answer |
|---|---|---|
| `POST /auth/magic-link` | `{ email }` | The same message whether or not the account exists |
| `POST /auth/magic-link/redeem` | `{ token }` (64 hex) | What `POST /auth/login` answers: a session, a second-factor challenge, or a pending new-device verification |
| `POST /auth/magic-link/redeem-code` | `{ email, code }` | The same |

`X-Client-Type` works as for the password: `admin` and `merchant` apply their sign-in gates and make the link open
their app; `mobile` delivers tokens in the body. A refused link or code is always `401` with one message, whatever the
reason.

## What is stored

`MagicLinkToken` (the `@kit/magic-link/prisma` fragment), one row per link:

| Column | Holds | Why |
|---|---|---|
| `tokenDigest` | SHA-256 of the 256-bit token | Looked up by; a leaked table holds no usable link |
| `codeHash` | bcrypt hash of the code | Six digits are cheap to try offline, so a slow hash |
| `expiresAt` | 15 minutes after the request | Long enough to open an inbox, short for a forwarded email |
| `usedAt` | When it signed in | Consumed by compare-and-set on `usedAt IS NULL` |
| `failedCodeAttempts` | Wrong codes so far | Five spend the link |

A new request expires the account's open links. The hourly identity cron soft-deletes links a week after use or an
hour after expiry. Erasing an account deletes its links. Row-level security: the owner's rows, or a system operation
(`auth.magic_link.request`, `auth.magic_link.redeem`, `maintenance.magic_link_cleanup`).

## Security

| Threat | Answer |
|---|---|
| Account enumeration by answer | Same message for every email; same `401` for every refusal |
| Account enumeration by timing | The code is hashed before the account is looked up; a code for an email with no open link is compared against a hash too |
| Guessing the code | Five wrong codes spend the link; requests are rate-limited (`credential` policy), redemptions too (`login` policy) |
| Two tabs or a replay | The compare-and-set lets exactly one request sign in (e2e: `magic-link-sign-in.e2e-spec.ts`) |
| A link for a locked, deactivated or erased account | Refused at redemption, not only at request |
| A stolen mailbox | The second factor still applies; the session records `MAGIC_LINK_TOTP` and so on, so the device list says how it signed in |

The second-factor challenge carries `firstFactor` in its signed reference, so a session completed after a magic link
is `MAGIC_LINK_TOTP`, `MAGIC_LINK_BACKUP_CODE` or `MAGIC_LINK_PASSKEY` (each with a `_NEW_DEVICE_CODE` variant), never
mistaken for a password sign-in.

## Dos and don'ts

- Do keep the email's lifetime and the issuer's (`MagicLinkIssuer`'s `ttlMs`) the same: the template is told it.
- Do send both secrets in one email: the code is what makes the phone work without deep links.
- Don't log the token or the code; only `magic_link.sign_in.rejected` with how it was presented (`via`).
- Don't mark the email verified on redemption without a decision: today it is not (the verification flow owns it).
