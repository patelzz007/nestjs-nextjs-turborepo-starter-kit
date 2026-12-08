---
title: "ADR 030: One Platform-Neutral Design Token Source"
description: Design tokens move out of hand-written CSS into packages/tokens, a TypeScript source with no platform dependencies that generates the web CSS variables and the mobile theme.
order: 160
author: Platform Team
category: Architecture decisions
date: 1791417600000
lastUpdated: 1791417600000
editedAt: 1795627920000
coverImage: /images/covers/adr/030-shared-design-token-source.webp
tags:
  - adr
  - ui
  - design-tokens
  - mobile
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
| Amended by | [ADR 079](079-mobile-visual-system.md) |
| Last verified | 2026-12-08 |

## Status

Accepted (2026-10-08). Implemented (2026-10-08): `packages/tokens`, consumed by `packages/ui` through\
the generated `web.css` (see [the mobile plan, section 5](../technical/mobile/mobile-app.md)).

## Context

Colors, radii and the other design tokens exist only as hand-written CSS variables in\
`packages/ui/src/styles/palette.css` and `tokens.css` (Tailwind v4, oklch colors). The web apps\
consume them through `packages/ui`. The Expo app cannot read those files, and React Native does\
not understand every CSS color form. Two hand-maintained token sets would drift, and every product\
built on this starter would inherit the drift.

## Decision

- Create `packages/tokens`: the single source of truth for design tokens, written in TypeScript,\
with no platform dependencies.
- It **generates** the web CSS variables that `packages/ui` consumes, replacing the hand-written\
values in `palette.css` and `tokens.css` (variable names stay the same, so components do not\
change), and the mobile app's Uniwind theme CSS in the same format (ADR 032).
- Generated output is never edited by hand. It is **committed**, produced by `pnpm tools tokens:generate`,\
and a test (run in CI) fails when the committed output is stale, the same discipline as\
generated migrations.
- Both platforms get the **same variable names and values**; only a thin wrapper differs (`:root` /\
`.dark` for web, Uniwind's `@layer theme` / `@variant` for mobile). The generator fails when any\
theme is missing a variable another theme defines.

## Alternatives

- **A separate token copy for mobile**: drifts.
- **Parse the web CSS to derive mobile tokens**: makes CSS the source of truth and couples mobile\
to web syntax.

## Consequences

- Changing a token is one edit, and both platforms follow.
- Web token ownership moves from `packages/ui` to `packages/tokens`.
- The generator and a check that the generated output is current become part of the toolchain.
