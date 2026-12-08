---
title: Documentation audit
description: The forensic audit (2026-12-08) of every documentation file — duplicates, contradictions, outdated claims, dead references, decisions that changed without an ADR, and the risks each poses to people and AI agents. Phase 2 of the documentation overhaul; nothing was changed.
order: 251
author: Platform Team
category: Engineering
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/documentation-overhaul/DOCUMENTATION-AUDIT.webp
tags:
  - docs
  - audit
---

Phase 2 of the documentation overhaul. Every file is listed in [the inventory](DOCUMENTATION-INVENTORY.md); the fix is
[the proposed structure](PROPOSED-STRUCTURE.md). **No existing document was changed.**

## The verdict in one table

| Measure | Value | Evidence |
| --- | ---: | --- |
| Documentation files | 441 | Inventory totals |
| Lines of documentation | 126,508 | Same; 43,440 of them are the generated API reference |
| Lines an agent may be routed to in `rules/` | 14,403 in 34 files | `wc -l rules/*.md` |
| Files whose source of truth is **Notion, not Git** | 215 (45,980 lines) | `source: kind: NOTION` in front matter; 239 entries in `docs/sync/manifest.json` |
| Current docs naming files that do not exist | 39 files, 80 references | Checker; ADRs and `docs/history/` counted separately below |
| Current docs and rules still describing RabbitMQ (removed 2026-12-08) | 28 files | `git grep -il rabbit` over `AGENTS.md`, `rules/`, `docs/technical/`, `docs/user-guide/`, READMEs; each hit read |
| Rules teaching `PrismaBaseRepository` (deleted 2026-12-08) | 3 rules, 5 code samples | `rules/02` lines 208–244 and 676, `rules/21` line 93, `rules/24` line 155 |
| Owner decisions with no ADR | 4 | A-4 |
| Broken Markdown links | 3 confirmed, 2 to check, 2 false positives | A-7 |
| Agent entry points stating the completion gate | 4, giving 3 different gates | A-5 |
| Subjects explained in 4 or more places | 7 | A-6 |

## Findings, most serious first

### A-1 — Notion is the source of truth for 215 files; the requested model is the opposite

| | |
| --- | --- |
| What | ADR 084 (Accepted 2026-11-07) makes Notion "the source" and the repository "the record". 215 docs files are generated from a live Notion workspace (every one links to `app.notion.com`). CI's Docs guard refuses a hand edit to any of them (`packages/tooling/src/docs-guard/docs-guard.ts`, `handEditedGeneratedFiles`), and `rules/14` tells agents to edit them in Notion |
| Requested model | Git is the engineering source of truth; Notion is a mirror |
| Why it matters now | Every content fix in this audit lands in a file the guard refuses. On 2026-12-08 the RabbitMQ removal could not update 13 of these pages for exactly this reason; they still describe RabbitMQ (A-3) |
| Blast radius of reversing it | ADR 084 superseded; `.github/workflows/docs-sync.yml`; the Docs guard's generated-file check; `docs/sync/manifest.json`; the front matter and banner of 215 files; `rules/14`; `notion-integration.md`; the `docs-publishing` API context and the admin **Operations → Docs sync** page, which exist to run the Notion → Git direction |
| What already exists for Git → Notion | `pnpm docs:import` copies repository pages into Notion, resumes from `.artifacts/docs-sync/import-state.json`, and is built not to create duplicates. It is the natural base for a mirror |
| Decision needed | **Owner decision D-1** in the proposed structure |

### A-2 — Agents are taught code that was deleted yesterday

`rules/02-backend-nestjs.md` (three samples), `rules/21-oop-and-solid-principles.md` and
`rules/24-golden-reference-implementations.md` show new repositories extending `PrismaBaseRepository`. That class was
deleted on 2026-12-08 (simplification step 4). An agent following the "golden reference" today would recreate the
deleted engine. `rules/21` also shows a `RabbitMqEventPublisher`. This is the clearest case of the risk the overhaul
exists to remove, and it should be fixed first whatever else is decided.

### A-3 — RabbitMQ is still described in 28 current files

RabbitMQ (container, health probe, operations card, `RABBITMQ_URL`) was removed on 2026-12-08. Still describing it:

| Kind | Files |
| --- | --- |
| Agent-facing | `AGENTS.md` (routing row), `rules/00`, `01`, `02`, `05`, `09` (title and a whole section), `12`, `15`, `17`, `18`, `21`, `23` (a decision-tree branch), `26`, `30`, `32` |
| Notion-generated (guard refuses edits) | `docs/technical/architecture.md`, `getting-started.md`, `messaging.md`, `configuration/api.md`, `api/routes.md`, `operations/ci.md`, `operations/local-infrastructure.md`, `operations/observability.md`, `operations/platform-operations-console.md`, `tooling/project-identity.md`, `email/mailpit-local-inbox.md`, `starter-kit-production-roadmap.md`, `docs/user-guide/11-operations-console.md` |
| ADR | `docs/adr/rabbitmq-placeholder.md` still says "Accepted" |

**Owned:** the removal on 2026-12-08 updated `README.md`, `GLOSSARY.md`, part of `rules/09` and the package READMEs,
listed the Notion pages for the owner, and missed the other rules above.

### A-4 — Four decisions changed without an ADR

| Decision (date) | Recorded in | ADRs that still say otherwise |
| --- | --- | --- |
| Remove the CQRS command bus, context by context (owner, 2026-12-07; 3 of 23 sub-steps done) | `docs/architecture-simplification/implementation.md` | 059 (selective CQRS), 096 (single-port reads), `rules/30`, `rules/02`, `ddd-cqrs-spec.md` |
| No domain entities where there are no invariants; catalog is the example (2026-12-08) | Same | 058, `rules/29`, `rules/24` |
| Remove the RabbitMQ placeholder (2026-12-08) | Progress log | `rabbitmq-placeholder.md` |
| NestJS → Go migration on hold (owner, 2026-12-07) | `docs/history/GO-MIGRATION-KIV-2026-12-07.md` | `docs/architecture/go-migration-plan.md` says "waiting for the go-ahead on Phase 1" |

ADR 069 (in-house observability) says "Accepted; not built yet". It is a proposal: `packages/observe`,
`packages/observe-web`, `packages/observe-native` and the `observe:*` scripts do not exist.

### A-5 — Four agent entry points, three different completion gates, dead globs

| File | Gate it states | Other defects |
| --- | --- | --- |
| `AGENTS.md` | format, lint, typecheck, test, test:e2e, ci:local (6) | Routes to `rules/29`–`31` and RabbitMQ |
| `.cursorrules` | lint, test, ci:local (3) | Duplicates `.cursor/rules/cursor.mdc` |
| `.cursor/rules/cursor.mdc` | format, lint, typecheck, test (4) | Names `tooling/oxlint/` (does not exist) |
| `INSTALL.md` | lint, test (2) | A leftover template: names `.cursor/rules/00-project-router.mdc`, `.github/copilot-instructions.md` (neither exists) and "rules/00 … rules/26" (there are 34) |

The three Cursor rules scoped by `globs` (`features.mdc`, `ui-kit.mdc`) match **nothing**: their patterns (`app/**`,
`features/**`, `components/ui/**`, `lib/tokens`) are relative to the repository root, where those folders do not exist.
`ui-kit.mdc` tells agents to run `pnpm tokens:generate`, which is not a script anywhere. There is no `rules/README.md`.

### A-6 — Seven subjects are explained in four or more places

| Subject | Where it is explained | Lines | The best current source |
| --- | --- | ---: | --- |
| Multi-tenancy | `docs/architecture/multi-tenancy-plan.md` (966), **an identical copy** in `docs/blog/multi-tenancy-plan.md` (806), `rules/31` (950), `authorization/tenancy-and-rls.md` (418), `database/rls-coverage.md` (92), 4 tenancy runbooks (259), ADR 062, 098 | 3,491 | `authorization/tenancy-and-rls.md` |
| DDD and CQRS | `ddd-cqrs-spec.md` (1,464), `ddd-cqrs-migration-plan.md` (2,308), `-handoff.md` (505), `-gaps.md` (140), `rules/29` (829), `rules/30` (693), `rules/02`, ADR 058/059 | 5,939 | None is current: the bus is being removed |
| Authentication | `security/authentication.md` (236), `security/token-refresh.md` (1,744), `magic-link.md` (80), `social-sign-in.md` (132), user guide 10, `rules/10`, 6 package READMEs | 2,192 + | `security/authentication.md` |
| Authorization | 5 pages in `technical/authorization/` (2,062), ADR 067 (494), 090–093, `rules/10`, `packages/authorization/README.md` | 2,556 + | `authorization/overview.md` |
| Local setup | `README.md` quick start (~175), `getting-started.md` (275), `operations/local-infrastructure.md` (170), user guide 01, `forking-the-starter.md` | ~700 | `README.md` quick start (it has no RabbitMQ) |
| Environment variables | `README.md`, `configuration/api.md` (314), `configuration/frontend.md` (350), `apps/api/.env.example` | ~700 | `.env.example` plus the schema in `apps/api/src/config/api-env.fields.ts` |
| Architecture overview | `README.md` §Architecture, `technical/architecture.md`, `context-map.md`, `rules/01`, `rules/26`, `ddd-cqrs-spec.md` | — | None alone; `context-map.md` lacks 2 contexts |

`rules/29`, `30` and `31` deserve a note. Each says of itself that it was "generated outside the repository … general
guidance, not a description of this codebase"; each found only 27–37 distinct rules among 180 numbered ones; and each
ranks itself below the plans this audit proposes to archive. They cost agents 2,472 lines to say what ADRs 058, 059,
062 and `rules/02` and `10` already say.

### A-7 — Dead references and broken links

| Where | Dead file or folder references | Expected? |
| --- | ---: | --- |
| Current docs, rules and READMEs | 80 in 39 files | **No** — these mislead |
| ADRs | 42 in 20 files | Yes: an ADR records the layout of its time (`apps/api/src/modules/…`, `src/common/…`). Leave them |
| Plans in `docs/architecture/`, `architecture-simplification/`, `blog/` | 79 in 12 files | Yes for archived plans |
| `docs/history/` | 73 in 21 files | Yes |

The worst current ones: `docs/technical/api/errors.md` (6, all under `apps/api/src/common/errors/`, which no longer
exists), `messaging.md` (5, `apps/api/src/messaging/`), `tooling/api-scripts.md` (4), `rules/01` (`packages/contracts`,
`packages/observability`, `apps/api/src/contexts/invoices`), `frontend/streams.md` (`packages/reactive`).

Broken links: none in `apps/docs/README.md`. **Corrected in phase 4a:** this audit first listed 3 there
(`./database.md#seed-data`, `../apps/api/src/…/registry.ts`, `./images/email/welcome.png`), but they are examples
inside backticks in a table that shows the link syntax, not links. `docs/technical/tooling/kit-compare.md` links `/components/tabs` and `/showcase/tabs`,
which are app routes, not files; check them. The two hits in the generated API reference are a regular expression in
prose, not links.

The CI link check (`apps/docs/scripts/check-links.ts`) covers Markdown links inside `docs/`. It does not check
backticked paths, READMEs outside `docs/`, or `rules/`, which is how these survived.

### A-8 — Length is working against readers and agents

| File | Lines | Comment |
| --- | ---: | --- |
| `docs/architecture/ddd-cqrs-migration-plan.md` | 2,308 | A finished plan |
| `docs/technical/mobile/mobile-app.md` | 2,129 | One page for the whole mobile app |
| `docs/technical/security/token-refresh.md` | 1,744 | One mechanism; a diagram and a table would carry it |
| `docs/architecture/ddd-cqrs-spec.md` | 1,464 | Describes a target being changed |
| `README.md` | 1,301 | An entry point that also holds 470 lines of screenshots |
| `docs/architecture/data-table-unification-plan.md` | 1,217 | A finished plan |
| `docs/technical/starter-kit-production-roadmap.md` | 1,189 | Done and open items mixed |
| `rules/00-non-negotiables.md` | 891 | Repeats rules found in 02, 05, 10, 21, 25 and 33 |

### A-9 — Tool-managed agent files that look like duplicates

`apps/web`, `apps/admin` and `apps/merchant` each have an `AGENTS.md` and a `CLAUDE.md`. They are written and re-added
by `next dev` (`node_modules/next/dist/server/lib/generate-agent-files.js`). Deleting them only creates an uncommitted
change the next time a dev server starts. The root `AGENTS.md` also carries a block managed by Turborepo, which
`"agentGuidance": false` in `turbo.json` would stop re-adding. They should be left alone and explained, not deleted.

### A-10 — Skills live in three places, and one copy has drifted

| Folder | Contents |
| --- | --- |
| `skills/` | 5 repository skills (codebase design, diagnosing bugs, grill-and-spec, code review, TDD) |
| `.agents/skills/` | 19 vendored skill packs |
| `.claude/skills/` | 18 symbolic links into `.agents/skills/`, plus 5 real folders (`domain-modeling`, `frontend-design`, `grill-with-docs`, `grilling`, `impeccable`) |

`.claude/skills/impeccable` is a separate copy that differs from `.agents/skills/impeccable` (`SKILL.md` and several
`reference/*.md` differ; only the `.agents` copy has `agents/`).

**Corrected in phase 4a (decision D-5):** this is not drift. Both copies are impeccable 4.7.0, built by the vendor for
two tools: the `.claude` copy carries Claude Code's front matter (`user-invocable`, `argument-hint`); the `.agents`
copy carries Codex's (`metadata.version`, `agents/*.toml`, `openai.yaml`). Replacing either with a link would break
the other tool, so both stay, and both are updated together from the vendor.

### A-11 — Status and metadata are inconsistent

| Problem | Evidence |
| --- | --- |
| ADR status written three ways | `**Status:** …`, a `## Status` section, and a bold first line |
| An ADR with no status | 001 |
| The ADR index disagrees with the records | Index lists 007 as "Accepted"; the file says "Superseded by 062" |
| An un-numbered ADR | `rabbitmq-placeholder.md` |
| Wrong ADR numbers in other docs | `data-table-unification-plan.md` cites `docs/adr/095-one-data-table.md` (it is 097; 095 is shutdown) |
| Front matter has three dates but no owner, status or source of truth | All 293 files in `docs/` |
| `docs/architecture/` mixes finished plans with current reference | 9 of its 12 files are plans |

### A-12 — Names in the docs that the code does not have

Environment variables documented as live but read nowhere in the source: `RABBITMQ_URL` (removed), the four
`RABBITMQ_*` compose variables, `FORCE_LOGIN_VERIFICATION` (`configuration/api.md`), `ORG_CREATION_FROZEN`
(`multi-tenancy-runbook.md`), `AUTHORIZATION_CACHE_BACKEND` and `USER_SESSION_CACHE_BACKEND` (`authorization/backend.md`;
ADR 072 replaced them). Scripts documented but missing: `tokens:generate` (`.cursor/rules/ui-kit.mdc`),
`observe:sourcemaps` and `observe:link` (ADR 069, unbuilt). The other "unknown" hits were ordinary words after `pnpm`
or Android/Expo error codes, and were dismissed after reading.

### A-13 — Misplaced documents

| File | Problem | Proposed home |
| --- | --- | --- |
| `audit/` (root) | Dated working notes from 2026-12-05 in the repository root | `docs/history/audit-2026-12-05/` |
| `INSTALL.md` | Not about installing the app | Delete (A-5) |
| `docs/blog/multi-tenancy-plan.md` | A copy of a plan, published as a blog post | Delete |
| `docs/technical/dos-and-donts.md` | Restates `rules/00` and `25` in prose | Delete; link the rules |
| `rules/26-junior-onboarding-guide.md` | A human guide inside the agent rulebook | `docs/getting-started/development.md` |

## Contradictions

| # | Document A says | Document B says | Reality (evidence) | Resolution |
| --- | --- | --- | --- | --- |
| C-1 | ADR 084, `rules/14`, `notion-integration.md`: Notion is the source | The overhaul brief: Git is the source | Notion is the source today (guard + manifest) | **Owner decision D-1** |
| C-2 | ADR 059, 096, `rules/30`, `ddd-cqrs-spec.md`: commands and queries go through the bus | Simplification plan (owner decision 2026-12-07): no bus | Both: 3 contexts moved, about 20 still on the bus | New ADR superseding 059 and 096; docs describe the transition honestly |
| C-3 | `rules/02`, `21`, `24`: extend `PrismaBaseRepository` | `rules/33`: a growing base repository is a smell | The class does not exist since 2026-12-08 | Rewrite 02, 21, 24 around the catalog example |
| C-4 | 28 files: RabbitMQ runs in Docker and is health-checked | `rules/09`: removed 2026-12-08 | `compose.yml` has no `rabbitmq` service; migration `20261208030000_remove_rabbitmq_dependency` | Remove from all current docs; supersede the placeholder ADR |
| C-5 | `go-migration-plan.md`: waiting for the go-ahead | `GO-MIGRATION-KIV-2026-12-07.md`: on hold | No Go code in the repository | Archive the plan with an "On hold" banner |
| C-6 | `AGENTS.md`: 6-command gate | `.cursorrules`: 3; `cursor.mdc`: 4; `INSTALL.md`: 2 | `AGENTS.md` is the owner's rule | Pointers stop restating the gate |
| C-7 | `context-map.md`: the contexts | `apps/api/src/contexts/` | `docs-publishing` and `operations` exist but are not in the map | Rewrite into the backend doc |
| C-8 | ADR index: 007 Accepted | ADR 007: Superseded by 062 | 062 is in force | Rebuild the index from the files |
| C-9 | `operations/ci.md`: `web-apps` shard is admin, merchant, web | `.github/workflows/ci.yml` (2026-12-08): admin has its own shard | `ci.yml` | Fix `ci.md` |
| C-10 | `data-table-unification-plan.md`: ADR 095 is "one data table" | `docs/adr/` | 097 is one data table; 095 is shutdown order | Archive the plan; fix the number |
| C-11 | ADR 069: Accepted | Repository | Nothing of it is built | Status: Proposed (or Deferred) |
| C-12 | `rules/29`–`31`: rules for this repo | Their own headers: "general guidance, not a description of this codebase" | — | Delete; keep the distinct rules in 02 and 10 |

## Outdated, by kind

| Kind | Count | Examples |
| --- | ---: | --- |
| Removed technology described as present | 28 files (RabbitMQ), 3 rules (base repository) | A-2, A-3 |
| Old folder layout (`src/modules`, `src/common`, `src/messaging`) in current docs | 80 references, 39 files | A-7 |
| Finished plans presented beside current reference | 9 files in `docs/architecture/`, 1 roadmap | A-11 |
| Decision reversed without a record | 4 | A-4 |
| Generated rulebooks below the documents they summarise | 3 (2,472 lines) | A-6 |

## Incomplete or missing

| Missing | Why it matters |
| --- | --- |
| `rules/README.md` | No single page says which rules always apply, which apply per app, and how conflicts resolve |
| One authoritative page each for authentication, authorization, multi-tenancy and database | Each is spread over 4–8 files (A-6) |
| A deployment overview that says what exists | Only DigitalOcean (`digitalocean-deployment.md`) and AWS storage/CDK (`infra/aws/README.md`) exist; nothing says which is the deployment path |
| An ADR index with dates and supersession | A-11 |
| A documentation lifecycle: who updates what, when | `rules/14` covers style and Notion mechanics, not ownership or triggers |
| A mechanical check for backticked paths and `pnpm` scripts in docs | A-7; the checker used for this audit is that check |
| A list of what is historical | Nothing tells an agent that `docs/architecture/*-plan.md` are finished plans |

## What this audit did not verify

| Not verified | Why | Consequence |
| --- | --- | --- |
| The prose of most pages, claim by claim | 126,508 lines. Mechanical checks covered every file; hand checks covered the ADR decisions above, the agent entry points, the CI doc, the tenancy and Go plans and the RabbitMQ and base-repository claims | Every page rewritten in phase 4 is verified against code then, and only those are marked current |
| The 24 generated API reference pages | Generated from `openapi.json`, regenerated 2026-12-08 | Accurate as of that run |
| Anything in Notion | No Notion connection is attached to this session, and live Notion must not be touched without the owner | Notion's copy is assumed equal to the generated files |
| Heading anchors in links | The checker drops `#…` | Some anchor links may be stale |

## Proposed deletions

| File | Reason | Its content goes to |
| --- | --- | --- |
| `INSTALL.md` | Leftover template; wrong file names; misleading name | Nothing unique (pre-push hook advice is in `rules/13`) |
| `.cursorrules` | Duplicate Cursor entry point with a wrong gate | `.cursor/rules/cursor.mdc` |
| `docs/blog/multi-tenancy-plan.md` | Identical copy of a plan | The plan (archived) |
| `docs/technical/dos-and-donts.md` | Prose copy of rules | `rules/00`, `rules/33` |
| `rules/29`, `rules/30`, `rules/31` | Generated, self-declared generic, duplicated by ADRs and hand-written rules | Distinct rules into `rules/02` and `rules/10` |
| `rules/22-architecture-terms.md` | Duplicate glossary | `GLOSSARY.md` |
| `.claude/skills/impeccable` (real copy) | Diverged duplicate of `.agents/skills/impeccable` | Replace with a link to the `.agents` copy, like the other 18 (owner to confirm which version is wanted) |

## Proposed consolidations

| Into | From |
| --- | --- |
| `docs/features/authentication.md` | `security/authentication.md`, `token-refresh.md`, `magic-link.md`, `social-sign-in.md` |
| `docs/features/authorization.md` | The five `technical/authorization/` pages except tenancy |
| `docs/features/multi-tenancy.md` | `authorization/tenancy-and-rls.md`, `database/rls-coverage.md`, current parts of `multi-tenancy-plan.md` and `rules/31` |
| `docs/architecture/database.md` | `technical/database.md`, `security/database-security.md`, `operations/separate-database-credentials.md`, `connection-pooling.md` |
| `docs/getting-started/setup.md` | `README.md` quick start, `getting-started.md`, `operations/local-infrastructure.md` |
| `docs/operations/environment-variables.md` | `configuration/api.md`, `configuration/frontend.md`, `README.md` §Environment variables |
| `docs/development/api-conventions.md` | The six `technical/api/` convention pages |
| `docs/architecture/backend.md` | `context-map.md`, `api/http-server.md`, `messaging.md`, current parts of `ddd-cqrs-spec.md` |
| `docs/architecture/overview.md` | `technical/architecture.md`, `README.md` §Architecture |
| `rules/32` | `rules/15`, `rules/17` |
| `rules/33` | `rules/18`, `rules/25` |
| `rules/00`, `rules/05` | `rules/27`, `rules/28` |
