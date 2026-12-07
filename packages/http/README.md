# `@kit/http`

HTTP plumbing for NestJS on Fastify that every product needs and none should rewrite: the path a security decision must use (Fastify routes on the decoded path, not `request.url`), Server-Sent Events handling (detection, the server-closing signal and the interceptor that ends streams on shutdown, the OpenAPI response decorator), the slow-request interceptor, the bracket-query pipe (`filter[status][in]=…`), JSON Schema nullable folding for Ajv, the envelope opt-out marker and the zod → OpenAPI converter.

It also carries the two mechanisms behind a product's API surface: the **exception pipeline** (a Strategy-based `ExceptionMapper`, the framework classifiers, the `DomainErrorClassifier` over a product's code table and the one `ApiExceptionFilter` that writes the error envelope) and **API versioning** (`ApiVersioning`: a controller annotated `since` a version is served on that version and every later one).

The product's guards, response envelope, its domain-error table, its ORM classifier (Prisma), its list of versions and its contract catalogue stay in the product.

|                         |                                                              |
| ----------------------- | ------------------------------------------------------------ |
| **Runtime**             | Node; NestJS 12 on Fastify 5 (peers)                         |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser bundles and mobile apps (they may import `./contracts` only) |

## Public exports

| Area          | Exports                                                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing       | `decodedRequestPath`, `routeTemplateOf`, `RoutedRequest`                                                                                                                                                          |
| Event streams | `isEventStreamRequest`, `HttpServerClosing`, `HttpServerClosingModule`, `EventStreamShutdownInterceptor`, `ApiEventStreamResponse`, `EVENT_STREAM_MEDIA_TYPE`                                                     |
| Interceptors  | `PerformanceInterceptor`, `SLOW_REQUEST_THRESHOLD_MS`                                                                                                                                                             |
| Validation    | `BracketQueryPipe`, `nullableAsTypeLists`, `SkipEnvelope`, `SKIP_ENVELOPE`                                                                                                                                        |
| OpenAPI       | `zodToOpenApi`, `zodStandardSchemaConverter`, `OpenApiSchema`; `serializeOpenApiArtifact` / `sortJsonKeys` (a byte-for-byte reproducible, committable OpenAPI file)                                              |
| Errors        | `ExceptionMapper`, `ExceptionClassifier`, `AppErrorClassifier`, `HttpExceptionClassifier`, `ClientStatusErrorClassifier`, `DomainErrorClassifier`, `ApiExceptionFilter`, `ApiExceptionFilterPorts`, `MappedError` |
| Versioning    | `ApiVersioning`, `ApiVersioningOptions`, `ConflictingApiVersionsError`                                                                                                                                            |

| Entry | What it gives |
| --- | --- |
| `@kit/http/request-info` (Node, no NestJS) | Who is calling and from where. `TrustProxyEnvSchema` (validates a trusted-proxy setting; "trust everyone" is refused), `TrustedProxies` (+ `toFastifyTrustProxy()` so Fastify agrees), `resolveClientIp` (TCP peer, or the first untrusted `X-Forwarded-For` hop behind trusted proxies only), `normalizeAddress`; `classifyIpAddress` (IANA special-purpose class + version); `readEdgeLocation` (CloudFront / Cloudflare / Vercel geo headers — read them only behind a trusted proxy); `parseUserAgent` (browser, OS, device type and model); `readUserAgent` / `readUserAgentHeader` / `MAX_USER_AGENT_LENGTH`; `RequestStartMiddleware` (correlation id echoed, client IP, User-Agent and edge location handed to the product's `RequestScopeRunner` — subclass it as the product's Nest middleware) |
| `@kit/http/contracts` (zod only) | `IpAddressScopeSchema`, `DeviceTypeSchema` — the vocabularies the readers answer in; a product storing them mirrors them in its database enums |

The rate-limit tracker keys stay in the product: they read the product's own request augmentation (`user`, API key).

## Options

None: the classes are NestJS providers. Import `HttpServerClosingModule` once and call `HttpServerClosing.begin()` from the server's `preClose` hook.

| Mechanism                                                | How the product plugs in                                                                                                                                                                                                 |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `new ExceptionMapper([...classifiers])`                  | Ordered classifiers; the first that answers wins, anything unmatched is `ExceptionMapper.unexpected()` (500, no detail leaked)                                                                                           |
| `new DomainErrorClassifier({ codeSchema, statusFor })`   | The product's domain-error codes (zod enum) and the HTTP status of each                                                                                                                                                  |
| `class GlobalExceptionFilter extends ApiExceptionFilter` | Pass `ApiExceptionFilterPorts`: the mapper, whether internals are exposed, how to read the correlation and user ids, and where failures are logged and recorded                                                          |
| `new ApiVersioning({ versions, uriPrefix })`             | The product's versions, oldest first, and the URI prefix. `@controller(path)` serves every handler on all versions; `@since(v)` marks a handler that replaces an older one; `enable(app)` turns Nest's URI versioning on |

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
