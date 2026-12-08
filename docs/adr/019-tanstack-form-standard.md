---
title: "ADR 019: TanStack Form Is the Form Standard"
description: New and migrated forms use @tanstack/react-form behind generic, data-agnostic Form primitives; react-hook-form and hand-rolled useState forms are migrated.
order: 114
author: Platform Team
category: Architecture decisions
date: 1790812800000
lastUpdated: 1790812800000
editedAt: 1795627860000
coverImage: /images/covers/adr/019-tanstack-form-standard.webp
tags:
  - adr
  - frontend
  - forms
  - tanstack
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

Accepted (2026-10-01). The `react-hook-form` migration finished on 2026-10-21: the merchant reward editor (`contexts/rewards/lib/reward-editor-form.ts`) and the admin select showcase moved to TanStack Form, and `react-hook-form` / `@hookform/resolvers` were removed from `apps/admin`, `apps/merchant` and `packages/ui`. (The "roadmap" this ADR originally referenced was retired; open work is tracked in [known gaps](../technical/README.md) and the issue tracker.)

## Context

The platform spec (§48) calls for TanStack Form behind generic primitives (`Form`, `Field`,\
`FieldLabel`, `FieldError`, `FormActions`). Today `react-hook-form` is used in six files (merchant\
reward forms, admin showcases) and most forms (auth, onboarding, KYB) are hand-rolled `useState`\
with `FormShell`. `packages/ui` already ships data-agnostic `Field*` primitives.

## Decision

- `@tanstack/react-form` is the single form library, alongside the TanStack Query / Table stack\
already in use.
- `packages/ui` gains generic `Form` and `FormActions` primitives bound to TanStack Form and the\
existing `Field*` components; they stay data-agnostic (the feature owns schema, values and\
submit logic).
- Validation uses the shared zod contracts from `packages/shared` — the same schema the API uses.
- Existing `react-hook-form` and `useState` forms are migrated; `react-hook-form` is removed once\
the last one moves.

## Consequences

- One mental model and one set of primitives for every form; client and server validate with the\
same schema.
- The `packages/ui` README's react-hook-form guidance was replaced by the TanStack Form section (2026-10-21).
- Migration touches auth, onboarding, KYB and reward forms, so it ships with Phase G's frontend\
error-policy work and is covered by the existing form tests plus new ones.
