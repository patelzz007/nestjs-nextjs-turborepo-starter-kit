---
title: "ADR 100: Effect at the Vendor Edge"
description: Kits that call third-party APIs (payments, email, SMS, push, social sign-in, GitHub) are written with Effect 4 inside and expose Promise façades outside; the NestJS app never runs Effect itself. One shared kit, @kit/effect, holds the errors, the call policy, the HTTP layer and the façade runtime.
order: 230
author: Platform Team
category: Architecture decisions
date: 1796342400000
lastUpdated: 1796342400000
editedAt: 1796342400000
coverImage: /images/covers/adr/100-effect-at-the-vendor-edge.webp
tags:
  - adr
  - architecture
  - packages
  - effect
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Partially implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero, owner's answer Q-6: `@kit/apns` is in scope and moves to Effect. Six vendor kits use Effect today (billplz, chip, hitpay, resend, twilio, fcm); apns does not yet. |

## Status

Accepted (2026-12-04, the owner's decisions E1, E2 and E8). Building: `@kit/effect` exists; the vendor kits follow in phase 8 of the packages programme.

## Context

The kits that talk to third parties all need the same things: a time limit on every call, retries only for failures a retry can fix, back-off with jitter, a precise error for every way a call can fail, response validation, and tests that never reach the vendor. Written by hand in each kit (as the payment gateways did with `fetch` and `AbortSignal.timeout`), these drift: one kit retries a refusal, another forgets the timeout, a third throws a string.

Effect expresses exactly these concerns as values (typed errors, `Schedule`, `Effect.timeout`, services provided by layers), but it is a different programming model from the NestJS application around it.

## Decision

| # | Decision |
|---|---|
| 1 | Effect **4.x** (the latest stable major) is used **inside vendor-facing kits only**. |
| 2 | Each such kit exposes its Effect programs **and** a **Promise façade** (a class whose methods return `Promise<T>` and reject only with `DomainError` subclasses). The NestJS app uses the façades; no `effect` import appears in `apps/`. |
| 3 | Vendor HTTP goes through **Effect's own HTTP client** (`effect/http`, with `@effect/platform-node`'s undici client in production). |
| 4 | Answers are validated with **Zod**, not Effect Schema: one schema system repository-wide (rules/28). |
| 5 | Inside a kit, failures are `Data.TaggedError`s; at the façade they become `DomainError`s through one mapping per kit (`@kit/effect`'s `toVendorCallFailure` for plain vendor failures). |
| 6 | Time limits and retries have defaults (15 s, 2 retries, 200 ms first back-off) that every kit's options can override. |
| 7 | Requests to a vendor carry **no trace propagation headers**: our trace ids are not handed to third parties. |
| 8 | Tests use `@effect/vitest` and a **scripted** `HttpClient` (`@kit/effect/testing`); no test calls a vendor. |
| 9 | Lint: Effect kits use `publicEffectPackageConfig`, which allows `never` **only** as a type argument of a qualified Effect type (`Effect.Effect<A, never, R>`); everywhere else, and in every other package, `never` stays banned. `as const` stays banned everywhere. |
| 10 | `effect` and `@effect/platform-node` are **peer** dependencies of every kit (one copy per product, like NestJS and Zod). |

## Consequences

- Every vendor kit fails, retries and times out the same way, from one tested implementation.
- The NestJS app's error mapping already answers `DomainError`s; a product adds an HTTP status for each `VENDOR_*` code once.
- Contributors to vendor kits learn Effect; contributors to the app do not need to.
- A product that is itself written with Effect can use a kit's programs directly instead of its façade.
