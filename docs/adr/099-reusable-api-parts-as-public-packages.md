---
title: "ADR 099: Reusable API Parts as Public Packages"
description: The API's plumbing and generic features move into MIT-licensed public packages under one npm scope and one shared version, built in this repository first and split into a packages repository of their own later; the product's business rules stay in the app. Supersedes the "one consumer stays in the app" rule for these packages.
order: 229
author: Platform Team
category: Architecture decisions
date: 1796256000000
lastUpdated: 1796256000000
editedAt: 1796256000000
coverImage: /images/covers/adr/099-reusable-api-parts-as-public-packages.webp
tags:
  - adr
  - architecture
  - packages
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
| 2026-12-08 | ADR Zero: partially implemented. The `@kit/*` packages exist in this repository. Publishing them, or splitting them into their own repository, comes later by design (owner's decision D2, 2026-12-07). |

## Status

Accepted (2026-12-03). Building: the working scope is `@kit/` until the real npm scope is chosen. The packages
plan (`docs/history/PLAN-2026-11-22-nest-packages.md`) and its implementation file
(`docs/history/IMPLEMENTATION-2026-11-24.md`) track the moves.

## Context

`rules/01` keeps code that one app uses inside that app. `apps/api` is the only NestJS app, so its plumbing (tenant
transactions, row-level security, the HTTP envelope, the outbox, idempotency, rate limits, storage, encryption,
audit) and its generic features (webhooks, feature flags, privacy, the authorization engine) sit beside the
product's business rules. Every product built on the kit copies them and then drifts, and a fix has to be applied
again, by hand, in each one.

## Decision

The reusable parts move to `packages/`, built by the rules of the packages plan (§3):

| Rule | Meaning |
|---|---|
| R1, R2, R14 | A public package depends only on public packages and npm. It never imports a private `@workspace/*` package, an app, or a private workspace's config. Lint enforces this (`@kit/config/oxlint/package`), and so does a repository guard test (`public-packages.test.ts`). |
| R3 | Database access goes through structural delegate ports. The app passes `tx.<model>`, and its own typecheck proves the generated client fits. No casts. |
| R4, R5 | Models ship as a Prisma fragment that `db:schema` merges into the one `schema.prisma`. Their security entries are combined into the app's declarations. |
| R6 | A package declares its permissions. The app's roles decide who holds them. |
| R7, R8, R9 | Options come through `forRoot()` and are validated by zod. Contracts live in a `./contracts` entry of their own. NestJS, Prisma, zod and pg are peer dependencies. |
| R12 | Each extraction is a move with no behaviour change. The OpenAPI document and the security snapshot stay identical. |

The packages are later split into one public, MIT-licensed packages repository and published as `<scope>/*` at one
shared version (Changesets, `fixed`). The products built on the kit are their second consumer, which satisfies
`rules/01`'s promotion rule. The business rules stay in `apps/api`: the permission catalogue's content, role
templates, the tenant Owner guardrails, the payment base, and which route checks which verb. After the split, the
app installs the packages from npm.

Private members follow the repository's naming in every public package, NestJS ones included: a leading underscore
(owner, 2026-12-03). That is the one rename a move makes.

## Alternatives

| Option | Why rejected |
|---|---|
| One repository per package (nestarc's way) | The packages could no longer be typechecked together, and each would need its own compatibility matrix. |
| Keep the packages in this repository for good | This repository may go private, while the packages are meant to be public. |
| Build in a separate repository from day one | Every move would need two coordinated releases. |
| Private `@workspace/*` packages, renamed later | Rejected by the owner: a rename touches every import twice. |
| Leave everything in the app | Products keep drifting. |

## Consequences

- The layout and package dependency graph in `rules/01` gain the new packages until the split, then lose them to
  installed dependencies.
- A change to a package is a release, so the packages need semver discipline and changelogs (`pnpm changeset`).
- The kit's own API stays the first consumer and the fullest integration test of every package.
- `pnpm tools scaffold-package <name>` writes a new package that already obeys every rule.
