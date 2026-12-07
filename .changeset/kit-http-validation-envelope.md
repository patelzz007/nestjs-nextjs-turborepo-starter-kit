---
"@kit/http": minor
---

Add request validation and the response contract: `ZodValidationPipe` (zod schemas compiled once into Ajv validators, with an `ajv+zod` default engine that always hands the handler the schema's parsed output), the request decorators (`ZodBody`, `ZodQuery`, `ZodListQuery`, `ZodParams`, `ZodParam`), the response decorators that document and enforce one schema per handler (`ZodResponse`, `ZodPaginatedResponse`, `ZodRawResponse`, `ZodFileResponse`), the Swagger error-envelope DTO and `ResponseInterceptor`, which parses every result with its contract and wraps it in the `{ success, data, meta }` envelope (the correlation id comes from a `CorrelationIdSource`). New dependency `ajv`; new peer `nestjs-zod`.
