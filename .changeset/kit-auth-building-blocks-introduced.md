---
"@kit/password": minor
"@kit/mfa": minor
"@kit/passkeys": minor
"@kit/auth-session": minor
"@kit/encryption": minor
"@kit/effect": minor
---

Introduce the authentication building-block kits.

- `@kit/password`: the `PasswordHasher` port with `BcryptPasswordHasher` (12 rounds), and the breached-password check — `HibpBreachedPasswordCheck` over Have I Been Pwned's k-anonymity range search in Effect (2.5 s, no retries, fails open), `SkippedBreachedPasswordCheck`.
- `@kit/mfa`: `TotpAuthenticator` (RFC 6238 over otplib, one period of skew, replay protection by time step, `otpauth://` URIs) and `BackupCodeGenerator`.
- `@kit/passkeys`: `WebAuthnRelyingParty` over `@simplewebauthn/server` (discoverable passkeys with user verification, attestation none, pinned RP ID and origins, the Android and Apple app association files) and the browser-safe ceremony contracts at `@kit/passkeys/contracts`.
- `@kit/auth-session`: `JwtCodec` (one HS256 codec per token kind, claims validated by Zod, `valid`/`expired`/`invalid` with a cause), `tokenRevocationOf` and the revoked-session lookback window, and `expiryToMilliseconds`/`expiryToSeconds`.
- `@kit/encryption`: one-time secrets — `randomToken`, `tokenDigest`, `isTokenDigest`, `secureEquals`, `numericCode`.
- `@kit/effect`: `VendorApi.text` for plain-text vendor answers.
