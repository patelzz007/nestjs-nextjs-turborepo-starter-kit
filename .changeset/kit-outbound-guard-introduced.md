---
"@kit/outbound-guard": minor
---

Introduce `@kit/outbound-guard`: SSRF-safe calls to URLs a user typed. `checkOutboundUrl` / `isAllowedOutboundAddress` (HTTPS only, no credentials, public addresses only, IPv6 forms that embed IPv4 refused), `createGuardedLookup` (every DNS answer checked; the socket connects to the checked address — no rebinding), and `GuardedHttpClient.post` (no redirects, a deadline, a response-size cap, every outcome a result).
