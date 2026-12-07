---
"@kit/api-key": minor
---

Introduce `@kit/api-key`: issuing a key (a fixed prefix plus a random secret, shown once, stored as its SHA-256 with a display prefix), reading the key a request presents (`Authorization: Bearer` or `X-API-Key`, a JWT is left alone), and `authenticateApiKey`, which tries the product's verifiers in order and checks the route's allowed scopes, answering an outcome rather than an HTTP error. Moved from the API's security kit and the POS credentials adapter; what a key is bound to (tenant, store, terminal), its table and the guard's error bodies stay in the application.
