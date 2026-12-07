---
"@kit/http": minor
---

Move the rest of the generic HTTP layer into the kit (N-04).

- `@kit/http/request-info`: `RequestStartMiddleware` — resolves the correlation id (echoed in `X-Correlation-Id`), the client IP behind trusted proxies, the User-Agent and the CDN edge location (trusted proxies only), and runs the request inside the product's `RequestScopeRunner`. A product binds it with one Nest subclass.
- `@kit/http`: `serializeOpenApiArtifact` / `sortJsonKeys` — an OpenAPI document as a deterministic, committable file.
