---
"@kit/magic-link": minor
"@kit/config": patch
---

Introduce magic-link sign-in.

- `@kit/magic-link`: `MagicLinkIssuer` (a 256-bit token stored as its SHA-256 digest, a six-digit code stored as a password hash; secrets made before the account lookup so timing reveals nothing), the `MagicLink` entity (single use, 15 minutes, five wrong codes spend it), the `MagicLinkRepository` port, the `MagicLinkToken` model fragment, its row-level security declaration, a seed builder and the browser-safe `/contracts`.
- `@kit/config`: the lint canaries (`lintAsIf`) run oxlint single-threaded, so a canary loads the JS plugins once instead of once per core.

The product (not versioned here):

- `@workspace/shared`: `POST /auth/magic-link`, `/auth/magic-link/redeem` and `/auth/magic-link/redeem-code` contracts, the magic-link email props, `SignInFirstFactor` on the two-factor challenge reference, eight `MAGIC_LINK*` sign-in methods, and `APP_LINKS.auth.magicLink`.
- `@workspace/api-client`: the three procedures, plus admin and merchant variants that send their client type.
- `@workspace/client`: "Email me a sign-in link" on the shared sign-in form (link or code), and `magicLinkToken` so `/auth/magic-link?token=` pages sign in on load and continue as after a password.
