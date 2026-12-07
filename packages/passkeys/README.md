# `@kit/passkeys`

The WebAuthn relying party over `@simplewebauthn/server` — passkey registration, passwordless sign-in and the passkey
second factor — the native app association files, and the ceremony contracts.

|                         |                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------- |
| **Runtime**             | Node (the root entry); any (`@kit/passkeys/contracts`: Zod only)                      |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                          |
| **Dependencies**        | `@simplewebauthn/server`, `zod`                                                       |
| **Forbidden consumers** | Browser and mobile code may import only `@kit/passkeys/contracts` (`SERVER_ONLY_KIT_PACKAGES`) |

## Use

```ts
const rp = new WebAuthnRelyingParty(
	{ rpId: "acme.test", rpName: "Acme", origins: ["https://acme.test"], challengeTtlMs: 300_000, androidApp: null, appleAppIds: [] },
	(ceremony, reason) => log.warn(`passkey ${ceremony} refused: ${reason}`),
);

// Registration
const options = await rp.registrationOptions({ userId, userName, displayName }, existingPasskeys);
await challenges.store(userId, options.challenge);
// later, having taken (and deleted) the stored challenge:
const registered = await rp.verifyRegistration(browserResponse, (challenge) => challenge === stored.challenge);
if (registered.verified) await passkeys.save(registered.value);

// Passwordless sign-in (an empty allow-list: the authenticator offers its discoverable passkeys)
const signIn = await rp.authenticationOptions([]);
const asserted = await rp.verifyAuthentication(assertion, storedKey, (challenge) => challenge === stored.challenge);
if (asserted.verified) await passkeys.bumpCounter(storedKey.credentialId, asserted.value.newCounter);

// Serve at /.well-known/assetlinks.json and /.well-known/apple-app-site-association
const { assetLinks, appleAppSiteAssociation } = rp.appAssociations();
```

| Export | What it is |
| --- | --- |
| `WebAuthnRelyingParty` | `registrationOptions`, `verifyRegistration`, `authenticationOptions`, `verifyAuthentication`, `userHandleOf`, `appAssociations` |
| `RelyingPartySettings` | RP ID, name, allowed origins, challenge lifetime, the Android app and Apple app ids |
| `CeremonyVerification` | `{ verified: true, value }` or `{ verified: false, reason }`; the reason is for the log only |
| `ChallengeCheck` | The product's single-use challenge check |
| `/contracts` | The ceremony option/response schemas, `MAX_PASSKEY_TRANSPORTS`, the app association schemas (browser-safe) |

## Rules it enforces

- Every passkey is discoverable (`residentKey: required`) and proves user verification.
- Attestation `none`: no device attestation chain is kept.
- Verification pins the RP ID and every allowed origin; a library refusal becomes `verified: false`, never a throw.

Storing challenges (single use, short-lived) and credentials (public key, sign counter, transports) stays with the product.

## Tests

Unit tests in `__tests__/` drive real ceremonies with a software authenticator (P-256 keys signed in-process), 100%
on all four coverage metrics (R11).
