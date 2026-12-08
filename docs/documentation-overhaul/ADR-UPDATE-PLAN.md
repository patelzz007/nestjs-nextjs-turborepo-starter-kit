---
title: ADR update plan
description: Every proposed ADR correction, supersession, new ADR, index change, architecture page and Notion mapping from the ADR reconciliation, with the reason for each and the questions only the owner can answer. Phase C of ADR Zero; awaiting review.
order: 254
author: Platform Team
category: Engineering
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/documentation-overhaul/ADR-UPDATE-PLAN.webp
tags:
  - adr
  - architecture
  - plan
---

Phase C of "ADR Zero". Built on [ADR-RECONCILIATION.md](ADR-RECONCILIATION.md).

**Approved by the owner on 2026-12-08, and carried out the same day (phase D).** The answers:

| # | Answer | Carried out as |
| --- | --- | --- |
| Q-1 | **c** | [ADR 106](../adr/106-explicit-deny-for-platform-overrides.md), Accepted; ADR 067 superseded in part, Phase 4 keeps `UserPermission.effect` |
| Q-2 | **a**, keep `docs/adr/` | `docs/adr/README.md` rewritten as the one index |
| Q-3 | "Remove it altogether" | ADR 069 marked **Deprecated** (withdrawn, never built). The file stays, because ADRs are never deleted; the page says not to build from it |
| Q-4 | Yes | [ADR 105](../adr/105-nestjs-stays-the-backend-go-migration-on-hold.md), Accepted |
| Q-5 | **a**, header only | ADR metadata table and revision history on all records; bodies untouched |
| Q-6 | Yes (**a**) | ADR 100 Partially implemented; `@kit/apns` moves to Effect (follow-up, not done in this docs work) |
| Q-7 | Yes (**a**) | [docs/architecture/overview.md](../architecture/overview.md). `docs/technical/architecture.md` keeps its mechanics sections, with a pointer at the top: the docs build's regression check protects its heading anchors and about ten links cite its sections |

## Questions only the owner can answer

| # | Question | Options | Recommendation and why |
| --- | --- | --- | --- |
| **Q-1** | **Explicit DENY.** ADR 067 (2026-10-28, its Q7 "No; grants only add") rejected explicit DENY. This mission says explicit DENY must be preserved. The code keeps platform-level DENY overrides (`UserPermission.effect`) only because 067's Phase 4 has not removed them; tenant-level DENY rows are ignored | **a.** 067 stands: finish Phase 4 and remove DENY. **b.** Explicit DENY everywhere: a new ADR supersedes 067's "no DENY" and adds DENY to the tenant model (code, RLS and CASL work). **c.** Record what exists: explicit DENY for **platform** direct overrides (DENY wins over any allow), the tenant model stays allow-only; a new ADR supersedes 067 on this one point | **c.** It matches the code today, honours "preserve explicit DENY" where DENY exists, and adds no new security code inside this docs work. **b** is a feature, to be planned on its own if wanted |
| **Q-2** | Where the single ADR index lives | **a.** Keep `docs/adr/` and rewrite `docs/adr/README.md` as the one index. **b.** Move to `docs/decisions/README.md` + `docs/decisions/adr/` as the mission's tree suggests | **a.** The mission calls its paths "intended locations, not a requirement to create redundant documents". 45 files outside `docs/` link to `docs/adr/`; D-3 kept the folders; and the Notion mirror matches ADR pages by their file path, so a move would create 105 new Notion pages instead of updating the existing ones |
| **Q-3** | ADR 069 (in-house observability) is accepted and not built. Still intended? | **a.** Yes: keep Accepted, Implementation "Not implemented". **b.** No: Deprecated, with a one-line reason. **c.** Not now: keep Accepted / Not implemented and add "deferred" with the reason in its revision history | Your call. Nothing in the code depends on it |
| **Q-4** | Record the Go migration as an ADR? It was approved on 2026-11-21 (plan only, no ADR) and put on hold on 2026-12-07 (decision D1) | **a.** New ADR 105 "NestJS stays the backend; the Go migration is on hold", Accepted, recording both dates. **b.** Leave it in the plan and the history note | **a.** A reversed major direction is exactly what ADRs are for, and both decisions were explicit |
| **Q-5** | How far to standardise the template | **a.** Add a metadata header to all 105 (Status, Date, Deciders only where recorded, Implementation, Last verified, Supersedes / Superseded by) and a "Revision history" section where a note is added; bodies untouched. **b.** Re-write every ADR into the full template | **a.** Re-writing bodies would rewrite history and invent "Decision drivers" and "Alternatives" sections the original authors did not write |
| **Q-6** | ADR 100 (Effect at the vendor edge): `@kit/apns` does not use Effect; the other six vendor kits do | **a.** In scope: apns moves to Effect later (Partially implemented). **b.** Out of scope: say so in 100's revision history | Your call |
| **Q-7** | Where the current-architecture baseline lives | **a.** New `docs/architecture/overview.md`, and `docs/technical/architecture.md` becomes a short pointer to it. **b.** Rewrite `docs/technical/architecture.md` in place | **a.** `docs/architecture/` is where architecture belongs; the pointer keeps the many links to the old page working |

## Changes to existing ADRs (history kept; notes added, nothing rewritten)

Every change below adds to the ADR. Original Context, Decision and Rationale stay as written.

| ADR | Change | Why (reconciliation row) |
| --- | --- | --- |
| All 105 | Metadata header (Q-5 a): lifecycle, implementation status, last verified 2026-12-08, supersession links | Separates decision status from implementation status, as the mission requires |
| 001 | "Superseded in part by 067 (role model)" | 067 redesigned roles on top of 001; 001 does not say so |
| 004 | "Superseded in part by 072"; implementation "diverged": `AUTHORIZATION_CACHE_BACKEND` replaced by declared cache tiers | 072 line 132 |
| 005 | Lifecycle **Superseded → Deprecated** (removed; nothing replaced it) | "Superseded" names no successor |
| 008, 009, 013, 014 | Revision note: `Organization` → `Tenant`, `OrganizationMembership` → `Membership`, `OrganizationLocation` → `Location`, `MerchantOrg` → `Tenant` + `TenantMerchantProfile`, `orgSlug` → `tenantSlug`; decision unchanged | F-2 |
| 010, 012 | Revision note: `app.current_organization_id` → `app.current_tenant_id`, `app_organization_member_of` → `app_tenant_member_of`; SQL now generated in `prisma/security` (089) | F-2, F-8 |
| 018 | "Lint part superseded by 063"; config now `packages/config/tsconfig/base.json` | F-8 |
| 020 | Revision note: the title's "no real provider yet" is historical; Billplz, CHIP and HitPay adapters exist | Row 020 |
| 026 | "Superseded in part by 067" alongside the recorded 058 | 067 states it supersedes 026's authorization parts |
| 045 | "Superseded in part by 072": the GitHub cache moved onto the cache module | 072 lines 34, 130 |
| 060 | Revision note: the port is `EmailRequestRelayPort` | F-9 |
| 067 | Per Q-1. With **c**: "Superseded in part by ADR 106 (explicit DENY for platform overrides)"; implementation "Partially implemented" with the Phase 4 remainder listed | F-1 |
| 069 | Per Q-3 | F-4 |
| 094, 097, 099, 100, 101, 102 | Implementation "Partially implemented" with what remains (each from its own text or the checks) | F-7 |
| 012, 017, 022, 025, 051, 071, 082, 083, 095 | Revision note: file paths moved (to `packages/*` by 099, to `prisma/security` by 089) | F-8 |
| 042, 076 | Verify by hand first (quick sign-in files; label-pack format), then note | Unverified rows |
| Placeholder | Indexed as "RabbitMQ placeholder (un-numbered)"; no renumbering | Renumbering would break links |

## New ADRs (only where a significant decision has no record)

| # | Title | Status when written | Depends on | Why |
| --- | --- | --- | --- | --- |
| N-1 (ADR 105) | NestJS stays the backend; the Go migration is on hold | Accepted (records the owner's D1, 2026-12-07; the 2026-11-21 plan approval as context) | Q-4 a | F-5 |
| N-2 (ADR 106) | Explicit DENY for platform direct overrides | Accepted only after Q-1 c is chosen; otherwise not written (a) or written as Proposed and planned as a feature (b) | Q-1 | F-1 |

Not proposed, on purpose: an ADR for the messaging split (015, 060, 088 and 103 already decide it; the overview states
the split in one place); ADRs for ordinary choices such as `@faker-js/faker`.

## The single index (`docs/adr/README.md`, or `docs/decisions/README.md` if Q-2 b)

| Section | Content |
| --- | --- |
| Numbering | Next free number, three digits, never reused; un-numbered legacy record listed as such |
| Lifecycle | Proposed, Accepted, Rejected, Superseded, Deprecated, with one sentence each |
| Implementation status | Not implemented, Partially implemented, Implemented, Implementation diverged, Unverified, Not applicable |
| Validity | Current, Partially current, Historical, Conflicting, Unverified, and how it differs from lifecycle |
| How to propose, supersede and update | Steps, and who approves (the owner); agents never mark anything Accepted |
| Views | Current accepted · Proposed · Rejected · Superseded / Deprecated · Unverified |
| Full table | Every ADR: number, title, lifecycle, implementation, validity, date, supersedes, superseded by |

`docs/adr/README.md` today is a different shape; it is replaced, not duplicated.

## Architecture baseline (Q-7)

`docs/architecture/overview.md`: the system as it is, each claim marked **CURRENT** (implemented and verified),
**APPROVED** (accepted, not fully built), **PLANNED** (intended, not decided) or **HISTORICAL**, and each linked to
its ADR. Sections: system structure and apps; backend (contexts, services, where the bus remains, ADR 101/102);
frontend (App Router, TanStack Query and Form, Zustand feature stores, nuqs, CASL projection); database (Prisma 7,
PostgreSQL, generated security SQL, RLS, restrictive tenant boundary); authentication; authorization (kernel, four
allow paths, DENY per Q-1, RLS as an independent boundary); multi-tenancy (tenant = company, locations = branches,
single and multi modes, no fallback tenant in multi mode); messaging and jobs (Kafka analytics, BullMQ jobs, Redis
state, the outbox, no RabbitMQ); infrastructure and deploys; constraints developers must follow.

## Rules (one place, no per-agent copies)

| File | Change |
| --- | --- |
| `rules/14-documentation.md` | New section "ADR maintenance": the mission's twelve rules, once |
| `AGENTS.md` | Routing row "Architecture decision, ADR" → `rules/14` and the index. No copy of the rules |
| `rules/21-oop-and-solid-principles.md` | `EmailRequestPort` → `EmailRequestRelayPort` (F-9; a factual fix, made now if allowed) |

## Notion (`docs/notion-sync/adr-mapping.md`)

One row per ADR: identifier, title, Git path, Notion page (the page id from `docs/sync/manifest.json` for the 99 ADR
pages already in Notion: 001–097 and the placeholder; "created on first mirror" for 098–104 and any new ADR),
lifecycle, implementation, validity, superseded by, last verified. The Notion ADR index is the mirrored
`docs/adr/README.md`, so current and historical views come from Git. No page ids are invented; nothing is sent to
Notion by this plan.

## Verification (phase E), automated where possible

| Check | How |
| --- | --- |
| No duplicate numbers; every link resolves | `check-links.ts` (exists) plus an ADR check |
| Every ADR has the header fields; every "Superseded by X" has a matching "Supersedes" in X | A small test in `apps/docs` (or the proposed `pnpm docs:check`), so it stays true |
| No historical ADR presented as current | The index's "Current" view lists only lifecycle Accepted with validity Current or Partially current |
| No proposed decision presented as approved | The test fails on an ADR marked Accepted with no date |

## Order of work after approval

1. Answers to Q-1 … Q-7.
2. ADR 105 (and 106 if Q-1 c); metadata headers and revision notes; covers.
3. The index; the architecture overview; rules/14 and AGENTS.md; `rules/21` fix.
4. `docs/notion-sync/adr-mapping.md`.
5. The ADR check; link check; docs tests. The full gate stays for the end of the whole overhaul.
