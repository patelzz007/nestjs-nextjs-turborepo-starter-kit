---
"@kit/storage": minor
---

Introduce `@kit/storage`: the provider-neutral object-storage, public-delivery, CDN-invalidation, malware-scanner and image-processor ports; the no-op CDN and scanner; stream, checksum, file-name, Postgres-text and ZIP helpers; and the S3/CloudFront (`./s3`), Firebase (`./firebase`) and sharp (`./sharp`) adapters, each SDK an optional peer. `./contracts` holds the storage provider and object locator (shared re-exports them). Moved from the API's `platform/infrastructure/storage`; the local driver (bound to the API's file routes), the product's MIME allowlist and magic-byte check, object paths per file category, the factories and the Nest module stay in the application.
