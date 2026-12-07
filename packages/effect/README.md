# `@kit/effect`

Effect at the vendor edge (ADR 100). The small shared layer every vendor kit (payments, email, SMS, push, social sign-in, GitHub) is built on, so each one fails, retries, times out and reaches the Promise world in exactly the same way:

- **Tagged vendor errors**: transport, timeout, refusal (4xx), rate limit (429), server error (5xx), unreadable answer. Each carries the vendor and the operation.
- **One mapping to a `DomainError`** (`toVendorCallFailure` → `VendorCallFailure` with a stable `VENDOR_*` code), so a NestJS app's existing error mapping answers every vendor failure.
- **The call policy** (`withVendorPolicy`): a time limit per attempt and jittered exponential retries, for the failures a retry can fix only.
- **JSON calls** over Effect's HTTP client (`sendJson`, `sendWithoutBody`, `withJsonBody`), every answer read through the caller's **Zod** schema.
- **The vendor HTTP layer** (`forVendor`, `vendorHttpClientLayer`): base URL and fixed headers on every request, **trace propagation off** (no `traceparent`/`b3` sent to third parties).
- **The façade runtime** (`FacadeRuntime`): builds a kit's services once, runs programs, resolves with values, rejects with the kit's `DomainError` (or a `FacadeDefect` when a program dies).
- **Test helpers** (`@kit/effect/testing`): a scripted `HttpClient` that answers in order and records every request. No test reaches a vendor (decision E8).

|                         |                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------- |
| **Runtime**             | Node (the HTTP layer uses `@effect/platform-node`'s undici client)                |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                      |
| **Peer dependencies**   | `effect` 4.x, `@effect/platform-node` 4.x, `zod` 4.x (one copy each in a product) |
| **Forbidden consumers** | Browser and mobile bundles                                                        |

## Public exports

| Entry                 | What it gives                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@kit/effect`         | `FacadeRuntime`, `FacadeDefect`; `sendJson`, `sendWithoutBody`, `withJsonBody`, `errorForStatus`, `retryAfterMs`; `withVendorPolicy`; `VendorCallOptionsSchema` and its defaults; the six tagged errors, `isRetryableVendorError`; `VendorCallFailure`, `toVendorCallFailure`, `VENDOR_CALL_FAILURE_CODES`; `forVendor`, `vendorHttpClientLayer` |
| `@kit/effect/testing` | `scriptedHttpClient`, `jsonAnswer`                                                                                                                                                                                                                                                                                                               |

## How a vendor kit uses it

```ts
// Inside the kit: an Effect program per vendor operation.
const getEmail = (id: string): Effect.Effect<Email, VendorCallError, HttpClient.HttpClient> =>
	withVendorPolicy(sendJson(HttpClientRequest.get(`/emails/${id}`), EmailSchema, { vendor: "resend", operation: "getEmail" }), CONTEXT, options);

// At the edge: a façade class with Promise methods (what a NestJS app injects).
export class Resend {
	private readonly _runtime = new FacadeRuntime(vendorHttpClientLayer({ baseUrl: "https://api.resend.com", headers: { authorization: `Bearer ${key}` } }));
	public getEmail(id: string): Promise<Email> {
		return this._runtime.run(getEmail(id), toVendorCallFailure);
	}
	public dispose(): Promise<void> {
		return this._runtime.dispose();
	}
}
```

## What the product supplies

| Piece                                                                                        | Why it is the product's                                   |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| The HTTP status for each `VENDOR_*` code                                                     | Which status answers a failure is a presentation decision |
| Each vendor's credentials and base URL, through the kit's options                            | Secrets and environments are the deployment's             |
| Overrides of the time limit and retries (`timeoutMs`, `retry.attempts`, `retry.baseDelayMs`) | Defaults: 15 s, 2 retries, 200 ms first back-off          |

## Lint

Effect kits use `@kit/config/oxlint/package`'s `publicEffectPackageConfig`: the public package rules plus one exemption, `never` as a type argument of a qualified Effect type (`Effect.Effect<A, never, R>`), which is Effect's spelling of "no error" or "no requirement" (decision E2). `never` stays banned everywhere else, and `as const` stays banned everywhere.
