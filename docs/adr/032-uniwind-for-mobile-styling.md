---
title: "ADR 032: Uniwind (Free) for Mobile Styling"
description: The Expo app styles with Uniwind's free tier on Tailwind v4 instead of NativeWind, so web and mobile share one Tailwind major version and one token CSS format, and the app still runs in Expo Go.
order: 162
author: Platform Team
category: Architecture decisions
date: 1791417600000
lastUpdated: 1791504000000
editedAt: 1795627920000
coverImage: /images/covers/adr/032-uniwind-for-mobile-styling.webp
tags:
  - adr
  - mobile
  - ui
  - styling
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

Accepted (2026-10-08). Implemented (2026-10-09) in piece 5 of the mobile plan: `apps/mobile` uses\
Uniwind 1.12 (free, MIT) on Tailwind 4.3. `global.css` imports `tailwindcss`, `uniwind` and\
`@workspace/tokens/mobile.css`, and is imported by the root layout; `withUniwindConfig` is the\
outermost Metro wrapper. The generated `mobile.css` needed no change: an `expo export` of the app\
showed Uniwind compiling both `@variant`s (oklch converted to hex, alpha kept), the `@theme inline`\
`var()` mapping (`bg-card` → `--card` per theme) and the radius scale (`rounded-lg` → 10).\
`rules/04-mobile-expo.md` now names Uniwind instead of NativeWind. With pnpm, Uniwind's Metro peers\
are pinned in `apps/mobile` to the Metro version Expo SDK 57 bundles (`0.84.5`); otherwise pnpm\
auto-installs the newest Metro for Uniwind alone. Updated (2026-10-24): SDK 58 bundles Metro\
`0.87.1`, which the pins now follow.

## Context

The web apps use Tailwind v4 with oklch CSS variables. Stable NativeWind (v4) requires Tailwind v3;\
the NativeWind version for Tailwind v4 is in preview. The mobile app must run in Expo Go, so it can\
use no custom native code. Design tokens come from one source (ADR 030).

## Decision

- Style the mobile app with **Uniwind's free (MIT) tier** on **Tailwind v4**.
- Uniwind Pro is not used: it ships native code (Nitro modules, Reanimated 4) that Expo Go cannot\
load.
- Mobile themes are CSS variables under Uniwind's `@layer theme` / `@variant` theming, generated\
from `packages/tokens` in the same CSS format (oklch included) as the web output.

## Alternatives

- **NativeWind v4 + Tailwind v3**: a second Tailwind major version in the repo and a second token\
CSS dialect.
- **NativeWind v5 (Tailwind v4)**: preview software in a starter kit.
- **Uniwind Pro**: needs a custom dev build, so no Expo Go.

## Consequences

- One Tailwind major version and one token CSS format across web and mobile.
- Every theme must define the same variables (Uniwind warns otherwise); the token generator\
guarantees it.
- Moving to Uniwind Pro later means leaving Expo Go for development builds.
