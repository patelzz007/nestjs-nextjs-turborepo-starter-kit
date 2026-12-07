---
"@kit/idempotency": minor
---

Add `@kit/idempotency/nest`: the NestJS side of the Idempotency-Key protocol.

- `IdempotencyInterceptor`: reads the key, refuses a non-JSON body, fingerprints the request, waits for or replays a duplicate (`Idempotent-Replayed: true`, a fresh correlation id in the replayed `meta`), and stores the handler's result.
- `@IdempotentRoute()` and `IDEMPOTENT_OPTIONS_METADATA`, the route marker the interceptor reads.
- The `IDEMPOTENCY_LEDGER` and `IDEMPOTENCY_HTTP_PORTS` injection tokens and the `IdempotencyHttpPorts` port, through which the product names a key's scope, its correlation ids and the wire form of a result.
- `@nestjs/common`, `@nestjs/core` and `rxjs` are optional peers: only `./nest` needs them.
