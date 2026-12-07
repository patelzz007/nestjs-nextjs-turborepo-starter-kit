# `@kit/outbound-guard`

Call a URL a tenant or user typed (a webhook endpoint, a link preview) without letting it reach the server's own
network — server-side request forgery (SSRF). Three layers, each usable alone:

1. **The URL policy** (`checkOutboundUrl`): HTTPS only, no credentials in the URL, no single-label or `.localhost`
   host, and a literal IP must be public.
2. **The guarded DNS lookup** (`createGuardedLookup`): every address the host resolves to must be public (a mixed
   answer is refused — that is how DNS rebinding hides a private address), and the socket connects to exactly the
   checked address, never a second lookup. IPv6 forms that embed an IPv4 address (mapped, NAT64, 6to4, Teredo) are
   refused too.
3. **The client** (`GuardedHttpClient.post`): the two above, no redirects followed, a deadline on the whole exchange, at
   most `maxResponseBytes` read, and every outcome a result (`answered`, `refused`, `timed_out`, `failed`) — it never
   throws.

| | |
|---|---|
| **Runtime** | Node (`node:dns`, `node:http(s)`, `node:net`) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/core`, `@kit/http` (its framework-free `./request-info` entry: the IP classification); peer `zod` |
| **Forbidden consumers** | Browser bundles and mobile apps |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/outbound-guard` | `checkOutboundUrl`, `isAllowedOutboundAddress`, `OutboundTargetPolicy`, `OutboundRefusalReason`, `OutboundUrlCheck`, `HTTPS_PROTOCOL`; `createGuardedLookup`, `lookupHostResolver`, `SYSTEM_HOST_RESOLVER`, `HostResolver`, `LookupAll`, `OutboundAddressBlockedError`; `GuardedHttpClient`, `OutboundPostRequest`, `OutboundPostResult`, `readAnswer`, `AnswerStream`, `RequestSettled`, `MonotonicClock` |

## Options

Plain constructor arguments; nothing reads `process.env`.

| Option | What it is |
|---|---|
| `OutboundTargetPolicy.allowLoopback` | Lets `http://localhost` and loopback through — development and tests only; a product must refuse it in production |
| `GuardedHttpClient(policy, resolver?, now?)` | The resolver defaults to the system DNS (`SYSTEM_HOST_RESOLVER`), the clock to `performance.now` |

```ts
const client = new GuardedHttpClient({ allowLoopback: false });
const result = await client.post({ url, body, headers: { "content-type": "application/json" }, timeoutMs: 10_000, maxResponseBytes: 4_096 });
if (result.kind === "refused") { /* nothing was sent: result.reason, result.message */ }
```

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11): the policy over every address class and IPv6
transition form, the lookup over scripted DNS (mixed answers, family filtering, resolver errors), and the client against
a real local server (answers, redirects not followed, byte cap, deadline, connection failure).
