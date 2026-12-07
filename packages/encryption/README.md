# `@kit/encryption`

Envelope encryption building blocks. `gcmEncrypt` and `gcmDecrypt` do AES-256-GCM with an optional associated data
binding and a stored form of `iv:tag:ciphertext` (`formatGcmEnvelope`, `parseGcmEnvelope`). The tenant key-management
port wraps and unwraps data keys with a key-encryption key the provider never hands out.
`LocalDevelopmentKeyManagementService` is the in-process provider for development and tests: a versioned key ring,
plus the pilot's legacy key ids.

| | |
|---|---|
| **Runtime** | Node (`node:crypto`) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/core`; peer `zod` |
| **Forbidden consumers** | Browser bundles |

## Public exports

| Export | What it is |
|---|---|
| `gcmEncrypt`, `gcmDecrypt`, `formatGcmEnvelope`, `parseGcmEnvelope`, `GcmEnvelope`, `GcmEnvelopeError`, `AES_256_KEY_BYTES` | AES-256-GCM. A wrong key, wrong associated data or tampered data throws `GcmEnvelopeError`. |
| `TenantKeyManagementPort`, `WrappedDataKey`, `TENANT_KEY_MANAGEMENT`, `TenantKekUnavailableError` | The port a KMS provider implements |
| `LocalDevelopmentKeyManagementService`, `localKekId`, `LOCAL_KEK_ID_PREFIX`, `LEGACY_PILOT_KEK_ID` | The local provider: `new LocalDevelopmentKeyManagementService(currentVersion, currentKey, previousKeys)` |

## Options

Plain constructor arguments; nothing reads `process.env`. Choosing a provider from configuration is the application's
job (in this repository: `tenant-key-management.factory.ts`).

## Required models

None. The tenant key records (`TenantEncryptionKey`) stay application tables (packages plan R3).

## Tests

Unit tests in `__tests__/`, at 100% on all four coverage metrics (R11).
