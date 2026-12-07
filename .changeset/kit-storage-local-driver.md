---
"@kit/storage": minor
---

Add `@kit/storage/local`: object storage on the local disk for development.

- `LocalObjectStorageAdapter({ root, tokens, routes, admitUploadMimeType? })` implements both `ObjectStorage` and `PublicDelivery`; every path is confined to `root`, every URL carries a signed, expiring token.
- `LocalStorageRoutes`: the product names its download, upload and public-asset routes; the kit never knows the product's URL scheme.
- `LocalTransferTokenService`: per-process HMAC tokens bound to one operation, file, container and key (constant-time verification, injectable clock), and `LocalTransferTokenError` with a closed reason set.
- `resolveLocalObjectPath` / `assertStrictlyInsideRoot` / `InvalidLocalObjectPathError`: the path-traversal guard.
