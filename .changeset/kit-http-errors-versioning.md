---
"@kit/http": minor
---

Add the exception pipeline and API versioning. `ExceptionMapper` runs an ordered list of `ExceptionClassifier` strategies (`AppErrorClassifier`, `HttpExceptionClassifier`, `ClientStatusErrorClassifier`, and `DomainErrorClassifier` over a product's code table) and falls back to a leak-free 500. `ApiExceptionFilter` turns a mapping into the error envelope, with the product's logging, correlation and failure recording passed as ports. `ApiVersioning` serves a controller on the version it was introduced in and every later one, and refuses conflicting declarations with `ConflictingApiVersionsError`.
