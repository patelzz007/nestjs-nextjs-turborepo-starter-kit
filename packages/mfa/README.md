# `@kit/mfa`

Second factors: TOTP (RFC 6238 over `otplib`) with one period of clock skew and replay protection by time step, and
one-time backup codes. Passkeys are [`@kit/passkeys`](../passkeys/README.md).

|                         |                                                                        |
| ----------------------- | ---------------------------------------------------------------------- |
| **Runtime**             | Node                                                                   |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)           |
| **Dependencies**        | `otplib`; `node:crypto` `randomInt` for unbiased backup-code picks     |
| **Forbidden consumers** | Browser and mobile code (server-only; listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Use

```ts
const totp = new TotpAuthenticator(); // reads Date.now; inject a clock in tests
const secret = totp.generateSecret();
const otpauthUri = totp.keyUri({ issuer: "Acme", label: user.email, secret }); // render as a QR code

const result = totp.verify(code, secret, user.lastTotpTimeStep); // null when never used
if (result.valid) {
	await users.update(user.id, { lastTotpTimeStep: result.timeStep }); // the same code can never be replayed
}

const codes = new BackupCodeGenerator().generate(); // 10 codes of 16 characters; show once, store only hashes
```

| Export | What it is |
| --- | --- |
| `TotpAuthenticator` | `generateSecret()`, `keyUri({ issuer, label, secret })`, `verify(token, secret, afterTimeStep)` |
| `TotpVerification` | `{ valid: true, timeStep }` or `{ valid: false }`; a code at or before `afterTimeStep` is refused |
| `TOTP_PERIOD_SECONDS`, `TOTP_EPOCH_TOLERANCE_SECONDS` | 30 s periods, one period of skew either way |
| `BackupCodeGenerator`, `BackupCodeOptions` | `generate()`: `count` codes of `length` characters from `charset` |
| `DEFAULT_BACKUP_CODE_*` | 10 codes, 16 characters, an alphabet without `0/O`, `1/I/L` look-alikes |

## Storage

Store the TOTP secret encrypted (`@kit/encryption`) and each backup code only as a password hash
(`@kit/password`'s `PasswordHasher`); single use is the product's (mark the matched code consumed in the same
transaction).

## Tests

Unit tests in `__tests__/` with a fixed clock, 100% on all four coverage metrics (R11).
