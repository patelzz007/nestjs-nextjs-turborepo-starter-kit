---
"@kit/http": minor
---

Introduce `@kit/http`: the routed path security decisions use, Server-Sent Events detection and shutdown (`HttpServerClosing`, `HttpServerClosingModule`, `EventStreamShutdownInterceptor`, `ApiEventStreamResponse`), the slow-request interceptor, the bracket-query pipe, JSON Schema nullable folding, the envelope opt-out and the zod → OpenAPI converter. Moved from the API's `platform/presentation/http`; the product's guards, envelope, error mapping and versions stay in the application.
