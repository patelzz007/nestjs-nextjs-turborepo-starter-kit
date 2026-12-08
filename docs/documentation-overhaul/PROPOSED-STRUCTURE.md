---
title: Proposed documentation structure
description: The target documentation system (2026-12-08) — one authoritative page per subject, what each page owns, the rules that keep it true, where history goes, how agents are routed, how the docs are checked, and how Notion mirrors Git. Phase 3 of the documentation overhaul; awaiting the owner's review.
order: 252
author: Platform Team
category: Engineering
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/documentation-overhaul/PROPOSED-STRUCTURE.webp
tags:
  - docs
  - audit
  - structure
---

Phase 3 of the documentation overhaul, built on [the inventory](DOCUMENTATION-INVENTORY.md) and
[the audit](DOCUMENTATION-AUDIT.md).

**Owner's answers (2026-12-08):**

| # | Answer | What it means for the work |
| --- | --- | --- |
| D-1 | Git | Git owns the docs; Notion is a mirror pushed from Git (phase 4b) |
| D-1b | "Running `pnpm docs:sync` would sync with Notion" | Read as: the Notion code stays, and the sync command the owner runs publishes Git → Notion. Phase 4b/6 points the sync at the Git → Notion direction; nothing runs against live Notion without the owner |
| D-2 | Keep (for now) | All 34 rules stay. Phase 4a fixes their content in place; no merges, deletions or `rules/README.md` |
| D-3 | Merge content inside | Top folders stay; consolidation happens inside them |
| D-4 | Yes | ADRs 101–103 written in phase 4a. Superseded ADRs are kept, never deleted; their status lines change in phase 4b (they are Notion-owned until then) |
| D-5 | My call | Keep both impeccable copies (see the table below) |
| D-6 | Phase 4a first | 4a and 4b done 2026-12-08 (`docs/history/PROGRESS-2026-12-08.md`); 4c, 5, 6, 7 next |

## Decisions for the owner

| # | Decision | Options | Recommendation and why |
| --- | --- | --- | --- |
| **D-1** | Which side owns the docs: Git or Notion? (audit A-1) | **A.** Git owns; Notion becomes a read-only mirror pushed from Git. **B.** Keep ADR 084: Notion owns 215 pages, and every fix in this overhaul is made in Notion and synced back. **C.** Split: Git owns engineering docs (`technical/`, `adr/`, `architecture/`), Notion owns the user guide and blog | **A.** It is what the brief asks for, and B means editing 215 pages in Notion, which nothing in this session can do. A needs a new ADR superseding 084, the sync workflow switched off, the Docs guard's generated-file check removed (its "Docs:" pull-request line check stays), and the `source` front matter and banner removed from 215 files. The existing `docs:import` (Git → Notion, resumable) becomes the mirror, and `docs/sync/manifest.json` already maps 239 files to their Notion page ids, so the mirror updates those pages instead of creating duplicates |
| **D-1b** | If A: what happens to the Notion → Git code (the `docs-sync` engine, the `docs-publishing` API context, the admin **Docs sync** page)? | **i.** Keep it as a starter-kit feature that products can switch on (`DOCS_SYNC_ENABLED`), unused by this repository. **ii.** Remove it | **i** for now. It is a working, tested feature of the kit (decision D2 of the simplification: kits stay). Its docs move to an "optional feature" page. Removing it is a separate code change, decided on its own |
| **D-2** | Shrink `rules/` from 34 files to 23 (+ a new `rules/README.md`) | As proposed below, or keep all 34 | Shrink. 14,403 lines is what agents may be routed into. The 11 files removed are merged or deleted; up to 77 files link to them and are updated in the same change |
| **D-3** | Folder layout: keep `docs/technical/`, `docs/adr/`, `docs/user-guide/`, or adopt the brief's tree (`getting-started/`, `architecture/`, `features/`, `development/`, `operations/`, `decisions/`)? | **A.** Keep the top folders; consolidate inside them. **B.** New tree | **A.** 268 files outside `docs/` link into `docs/technical/`, 45 into `docs/adr/`; the docs site and Notion pages are addressed by these paths. The brief's goal (one authoritative page per subject) is met without moving the folders. The brief's `docs/decisions/README.md` becomes the existing `docs/adr/README.md`, rebuilt |
| **D-4** | Record the simplification decisions as ADRs now, while the programme is 3/23 through step 6 | Now, or when the programme ends | **Now.** ADR 101 "Commands and queries are plain services" (supersedes 059 and 096, status Accepted, in progress), ADR 102 "Domain entities only where there are invariants" (amends 058), ADR 103 "RabbitMQ removed" (supersedes `rabbitmq-placeholder.md`). The backend page describes the transition honestly: which contexts are moved, which are not |
| **D-5** | `.claude/skills/impeccable` is a diverged copy of `.agents/skills/impeccable` | Keep the `.claude` copy, keep the `.agents` copy, or keep both | Tell me which is the version you use; the other becomes a link, like the other 18 skills. **Decided (owner: "your call"): keep both.** They are the vendor's 4.7.0 builds for Claude Code and Codex, not a drift (audit A-10) |
| **D-6** | Order of work against the unfinished simplification programme | Docs first, code first, or interleave | **Phase 4a now** (below: the agent-facing fixes that do not depend on D-1), then the rest of phase 4 once D-1 is answered. Pages describing contexts still being changed get the transition note and are re-verified when each step lands |

## The structure (option D-3 A)

Everything marked **★** is the one authoritative page for its subject. A subject is explained only there; every other
page links to it.

```text
/
├── README.md                    ★ Entry point: what, why, stack, apps and packages, prerequisites, 5-step quick start, links (~250 lines)
├── AGENTS.md                    ★ Agent router: start sequence, gate, routing table into rules/ (short)
├── CLAUDE.md                      "@AGENTS.md" (Claude Code reads CLAUDE.md)
├── GLOSSARY.md                  ★ Every term (absorbs rules/22)
├── CHANGELOG.md                   Pointer to docs/blog/changelog.md
├── enhancements.md              ★ The one backlog (absorbs the roadmap's open items)
├── rules/
│   ├── README.md                ★ NEW: which rules always apply, per app, per subject; precedence; the gate
│   └── 00 … 33                    23 files (see the rules plan)
├── skills/                        5 repository skills (unchanged)
├── .cursor/rules/*.mdc            5-line pointers into AGENTS.md / rules/, with globs that match
└── docs/
    ├── README.md                ★ Docs homepage: the subject → authoritative page table, folder map, how to change docs
    ├── user-guide/                Operators (unchanged, fixed)
    ├── technical/
    │   ├── getting-started.md   ★ Setup and local services (absorbs README quick start detail, local-infrastructure)
    │   ├── development.md       ★ Everyday commands, the gate, tooling (absorbs tooling/*, rules/26, certification)
    │   ├── architecture.md      ★ System overview: apps, packages, request path, contexts (absorbs context-map, http-server)
    │   ├── backend.md           ★ NestJS contexts, application services, transactions, events, outbox, messaging, the CQRS transition
    │   ├── frontend.md          ★ Next.js apps, server/client split, TanStack, Zustand, nuqs, the UI kits, API client
    │   ├── mobile.md            ★ The Expo app (mobile-app.md, shortened)
    │   ├── database.md          ★ Prisma 7, connections, migrations, generated security SQL, seeds, dev/prod procedures
    │   ├── api-conventions.md   ★ Routes, errors, list queries, response contracts, versioning, idempotency
    │   ├── security/
    │   │   ├── authentication.md ★ Sign-up, sign-in (password, magic link, social, passkeys), MFA, tokens, refresh, logout, sessions
    │   │   └── security.md       ★ Threat model, data classification, encryption and keys, database roles
    │   ├── authorization.md     ★ Roles, permissions, resource/action, evaluation, explicit deny, backend and frontend enforcement
    │   ├── multi-tenancy.md     ★ Tenant model, context, ownership, scoped roles, isolation, RLS, system access
    │   ├── features/              Feature guides that stay separate: feature flags, saved views, kanban, POS, GitHub, analytics, webhooks, notifications, docs publishing
    │   ├── components/            Front-end component guides (carousel, date pickers, QR, PDF, toasts …)
    │   ├── operations/
    │   │   ├── deployment.md     ★ What deploys where (DigitalOcean today), migrations in production, rollback
    │   │   ├── environment-variables.md ★ Every variable, generated from the env schemas where possible
    │   │   ├── ci.md             ★ CI jobs and local CI
    │   │   ├── monitoring.md     ★ Logs, health checks, the operations console, SLOs
    │   │   ├── tenancy-runbook.md  Onboarding, suspension, switching mode
    │   │   └── …                   Provider setup runbooks (Resend, push, S3, Firebase, HitPay, superadmin bootstrap)
    │   └── api-reference/         GENERATED (unchanged)
    ├── adr/
    │   ├── README.md            ★ The decision index: ADR | Title | Status | Date | Supersedes
    │   └── NNN-*.md               Unchanged decisions; status lines normalised; 101–103 added
    ├── blog/                      Engineering blog (minus the duplicated plan)
    ├── history/                 ★ THE archive: dated notes, finished plans, audits. Never published
    ├── generated/                 openapi.json, api-samples.json
    └── notion-sync/               The Notion mirror's manifest and structure (phase 6)
```

What moves into `docs/history/`: the nine finished plans in `docs/architecture/` (`ddd-cqrs-*` ×4,
`multi-tenancy-plan`, `authorization-simplification-plan`, `data-table-unification-plan`, `folder-structure-plan`,
`notion-docs-plan`), `go-migration-plan` (with an "On hold since 2026-12-07" banner),
`starter-kit-production-roadmap.md`, the root `audit/` folder, and later `architecture-simplification/` and
`documentation-overhaul/` when those programmes end. `docs/architecture/` then holds only `state-machines.md`, which
moves to `technical/`, and the folder goes.

No `docs/archive/`: `docs/history/` already is the archive, already unpublished (`apps/docs/src/lib/publishing.ts`).

## The authoritative pages

"Owner" is a proposed role for you to confirm. "Re-verify when" is the change-driven trigger (no expiry dates): a pull
request touching those paths must say in its "Docs:" line whether the page was checked.

| Page | Owns the subject of | Absorbs | Proposed owner | Re-verify when these change |
| --- | --- | --- | --- | --- |
| `README.md` | What the project is, how to start | README's current screenshots move to a `docs/user-guide/tour.md` | Maintainer | Root `package.json`, `.nvmrc`, `compose.yml` |
| `technical/getting-started.md` | Prerequisites, install, local services, first run, troubleshooting | `getting-started.md`, `operations/local-infrastructure.md`, README quick start detail | Maintainer | `compose.yml`, `.env.example` files, `package.json` scripts, `apps/api/prisma/seed/` |
| `technical/development.md` | Commands, the gate, local CI, tooling, conventions for contributors | `tooling/*.md` (7), `rules/26`, `certification-exercise.md` | Maintainer | `package.json` scripts, `packages/tooling/`, `turbo.json` |
| `technical/architecture.md` | The system as a whole | `architecture.md`, `context-map.md`, README §Architecture | Backend | `apps/*/`, `packages/*/` added or removed; `apps/api/src/contexts/` |
| `technical/backend.md` | How the API is built | `api/http-server.md`, `messaging.md`, current parts of `ddd-cqrs-spec.md` | Backend | `apps/api/src/platform/`, `apps/api/src/contexts/*/application/`, `packages/messaging/`, `packages/outbox/` |
| `technical/frontend.md` | How the web apps are built | `frontend/routing.md`, `frontend/admin-panel.md`, `frontend/streams.md` | Frontend | `apps/{web,admin,merchant}/`, `packages/client/`, `packages/ui/` |
| `technical/mobile.md` | How the mobile app is built | `mobile/mobile-app.md` (2,129 → target under 600 lines) | Mobile | `apps/mobile/` |
| `technical/database.md` | Prisma, migrations, RLS SQL generation, seeds | `database.md`, `database/adding-a-table.md`, `operations/connection-pooling.md` | Backend | `apps/api/prisma/`, `packages/database/`, `packages/rls/` |
| `technical/api-conventions.md` | HTTP contract rules | `api/README.md`, `routes.md`, `errors.md`, `list-queries.md`, `response-contracts.md` | Backend | `apps/api/src/platform/presentation/`, `packages/shared/src/schemas/api/` |
| `technical/security/authentication.md` | The whole sign-in lifecycle, with sequence diagrams | `authentication.md`, `token-refresh.md` (1,744 → one section), `magic-link.md`, `social-sign-in.md`, `mobile/passkeys-on-a-phone.md` (concepts) | Backend | `apps/api/src/contexts/identity/`, `packages/{auth-session,magic-link,passkeys,mfa,social-sign-in,password}/` |
| `technical/security/security.md` | Threat model, data classes, encryption, keys, database roles | `threat-model.md`, `data-classification.md`, `encryption-and-kms.md`, `key-rotation.md`, `database-security.md`, `operations/separate-database-credentials.md` | Backend | `packages/encryption/`, `apps/api/prisma/security/` |
| `technical/authorization.md` | Roles, permissions, deny, enforcement in API, UI and database | `authorization/overview.md`, `backend.md`, `frontend.md`, `recipes.md` | Backend | `apps/api/src/contexts/authorization/`, `packages/authorization/`, permission catalogue in `packages/shared` |
| `technical/multi-tenancy.md` | Tenants, isolation, RLS, system access | `authorization/tenancy-and-rls.md`, `database/rls-coverage.md`, the still-true parts of `multi-tenancy-plan.md` and `rules/31` | Backend | `apps/api/src/contexts/tenancy/`, `packages/tenancy/`, `packages/rls/`, RLS SQL |
| `technical/operations/environment-variables.md` | Every variable, default and secret | `configuration/api.md`, `configuration/frontend.md`, README §Environment variables | Maintainer | `apps/api/src/config/api-env.fields.ts`, every `.env.example` |
| `technical/operations/deployment.md` | Build, deploy, migrate, roll back | `operations/digitalocean-deployment.md`; links `infra/aws/README.md` | Maintainer | `.github/workflows/deploy*.yml`, `infra/` |
| `technical/operations/ci.md` | CI and `ci:local` | `operations/ci.md` | Maintainer | `.github/workflows/`, `packages/tooling/src/ci-local/` |
| `technical/operations/monitoring.md` | Logs, health, metrics, ops console, SLOs | `observability.md`, `platform-operations-console.md`, `slos-and-capacity.md`, `transaction-log.md` | Backend | `packages/health/`, `packages/logging/`, `apps/api/src/contexts/operations/` |
| `adr/README.md` | Which decisions hold | — | Maintainer | Any new or changed ADR |
| `docs/README.md` | Where everything is | `technical/README.md` | Maintainer | Any page added, moved or removed |

Pages not listed stay as they are, fixed where the audit found errors.

## The rules plan (option D-2)

| Today | Becomes | Why |
| --- | --- | --- |
| *(none)* | `rules/README.md` | The rule index the brief asks for: always-on rules, per-surface rules, precedence, the gate, which docs to read |
| 00, 27 | 00 (shorter; array-index rule inside) | 00 repeats itself across 891 lines |
| 01–14, 16, 19, 20, 23, 24 | Same files, fixed | RabbitMQ, the base repository and dead paths removed; 02, 21, 24 rewritten around the catalog example and the CQRS transition |
| 05, 28 | 05 | Runtime validation is the same subject as contracts |
| 15, 17, 32 | 32 | One process for agents, not three |
| 18, 25, 33 | 33 | One checklist for "done" and for review |
| 22 | `GLOSSARY.md` | One glossary |
| 26 | `technical/development.md` | A guide for people, not a rule |
| 29, 30, 31 | Deleted; distinct rules into 02 and 10 | Generated, generic by their own account, and 30 contradicts the current decision |

Result: 23 rule files plus the index. Kept numbers do not change, so the 203 files that cite rules by number keep
working except for references to the 11 removed files, which are updated.

### Agent entry points

| File | Becomes |
| --- | --- |
| `AGENTS.md` | Start sequence, the 6-command gate, a routing table into `rules/README.md`; the "No acceptable shortcut" and conflict sections stay. Adds the anti-hallucination rules below |
| `CLAUDE.md` | Unchanged (`@AGENTS.md`) |
| `.cursor/rules/cursor.mdc` | "Read `AGENTS.md`." No gate of its own, so it cannot drift |
| `.cursor/rules/*.mdc` (4 scoped) | Same pointer, globs fixed to `apps/api/src/**`, `apps/*/app/**` and `packages/ui/**` |
| `.cursorrules`, `INSTALL.md` | Deleted |
| `apps/{web,admin,merchant}/AGENTS.md` | Left alone: Next.js writes them (audit A-9) |
| Copilot | No file today; none added. Copilot reads `AGENTS.md` |

Rules added to `AGENTS.md` (Part 7.3 of the brief): read the code before trusting a doc; read the authoritative page
before a structural change; update docs in the same change; never document planned work as built; never invent an
environment variable, endpoint, script or table, because the docs check will fail it; never change an accepted decision
without a new ADR; report contradictions instead of choosing one; never create a new doc when an authoritative page
covers the subject.

## Source of truth and cross-references

| Rule | Detail |
| --- | --- |
| Precedence | 1. Code and executable config. 2. The ★ page. 3. Accepted ADRs. 4. Superseded ADRs. 5. `docs/history/` |
| One home per subject | A subject is explained on its ★ page only. Other pages give one sentence and a link |
| ADRs say why, not how | An ADR is never the description of the current system; the ★ page is. An ADR whose decision changed is marked Superseded and links forward; its text is never rewritten |
| No copies of the schema | Docs link to `schema.prisma`, the env schemas and `openapi.json`; they do not paste them |
| Generated stays generated | `api-reference/` and `docs/generated/` are only written by their generators |
| Plans are history | A plan lives in `docs/architecture-simplification/` style folders while running, then moves to `docs/history/` |

## Metadata

The front matter already carries `title`, `description`, `category`, `date`, `lastUpdated`, `editedAt`, `tags` and
`coverImage`, validated by `packages/docs-content`. Only the ★ pages gain two fields, which needs a small schema change
in `packages/docs-content/src/front-matter.ts`:

```yaml
status: current            # current | historical
sourceOfTruth:             # the paths whose change means this page must be re-checked
  - apps/api/src/contexts/identity
  - packages/auth-session
```

`lastVerified` is not added: `lastUpdated` already exists and is set by hand when a page is checked. Nothing expires by
date; `sourceOfTruth` drives re-verification (below).

## Lifecycle

| When a change touches… | The pull request must… |
| --- | --- |
| A path listed in a ★ page's `sourceOfTruth` | Update that page, or say in its "Docs:" line why it is still true (the existing Docs guard already requires the line; it would also name the pages) |
| A decision recorded in an ADR | Add a new ADR and mark the old one superseded |
| An env var, script, endpoint or table | Keep the docs check green (it fails on names that do not exist) |
| Nothing a ★ page claims | Nothing: no documentation noise |

## Automation (option: one small check)

There is already a link check (`apps/docs/scripts/check-links.ts`, CI) and the Docs guard. Proposed: extend the existing
tooling rather than add a tool. One command, `pnpm docs:check` in `packages/tooling`, run in CI:

| Check | Exists today? |
| --- | --- |
| Internal Markdown links in `docs/` | Yes (`check-links.ts`); extend to `rules/`, root and package READMEs |
| Backticked repository paths exist | No: add (this audit's checker, made a tested module) |
| `pnpm <script>` names exist | No: add |
| Backticked `UPPER_SNAKE` env names appear in an env schema or `.env.example` | No: add |
| ADR file has one status line in the standard form; index matches the files | No: add |
| ★ pages have `status` and `sourceOfTruth` | No: add |
| Docs guard: "Docs:" line; `sourceOfTruth` pages named when their paths change | Partly (the "Docs:" line); extend |

No Markdown linter or formatter is proposed. Oxfmt here formats only code files (every workspace's `format` script
lists `ts,tsx,mts,cts,js,jsx,mjs,cjs`). A style linter would add a tool to catch cosmetic problems; the risk the audit found is false references,
which the check above catches. The check proves references are real. It cannot prove prose is true; that stays a
review duty.

## Notion

Under D-1 A, Git is the source and Notion a mirror. No Notion connection is attached to this session, and the live
workspace is not touched until the Git docs are consolidated, verified and you approve.

| Rule | How |
| --- | --- |
| No duplicates | The mirror reuses the 239 page ids already in `docs/sync/manifest.json`; a page with no id is created once and its id recorded |
| Every page names its source | A header callout: "Mirror of `<path>` at `<commit>`. Edit in Git." |
| Superseded never looks current | ADR pages carry their status in the title; archived pages are moved to a Notion "History" page, not left in place |
| Notion edits are proposals | The mirror overwrites; a change wanted from Notion becomes a Git pull request |
| Generated reference | API reference pages are link-only (43,440 lines of generated tables do not belong in Notion) |

Proposed Notion tree (each node maps to one ★ page or index):

```text
Engineering Knowledge Base          ← docs/README.md
├── Project overview                ← README.md
├── Getting started                 ← technical/getting-started.md, technical/development.md
├── Architecture                    ← technical/architecture.md, backend.md, frontend.md, mobile.md, database.md
├── Security                        ← security/authentication.md, security/security.md, authorization.md, multi-tenancy.md
├── API conventions                 ← technical/api-conventions.md (+ link to the API reference on the docs site)
├── Operations                      ← operations/deployment.md, environment-variables.md, ci.md, monitoring.md, runbooks
├── Features                        ← technical/features/*
├── User guide                      ← user-guide/*
└── Architecture decisions          ← adr/README.md, then one page per ADR with its status
```

The machine-readable manifest (`docs/notion-sync/manifest.json`) and its readable twin (`MANIFEST.md`) are written in
phase 6 from this tree.

## Phases from here

| Phase | Work | Needs |
| --- | --- | --- |
| **4a** | Agent-facing fixes that do not touch Notion-owned files: `rules/02`, `21`, `24` (base repository), RabbitMQ in `AGENTS.md` and 14 rules, Cursor pointers and globs, delete `INSTALL.md` and `.cursorrules`, `rules/README.md`, ADRs 101–103, ADR status lines and index, `apps/docs/README.md` links | Your go-ahead on D-2, D-4 |
| **4b** | Switch ownership to Git: front matter and banners off 215 files, manifest retired, guard check removed, ADR superseding 084, `rules/14` rewritten | D-1 |
| **4c** | Consolidation into the ★ pages, archive moves, deletions, `docs/README.md` rebuilt | D-1, D-3 |
| **5** | Verify every ★ page against the code; `pnpm docs:check` built and green | — |
| **6** | `docs/notion-sync/` (README, MANIFEST.md, manifest.json, notion-structure.md, export/) | D-1 |
| **7** | Final review, `FINAL-REPORT.md`, the full gate | — |
