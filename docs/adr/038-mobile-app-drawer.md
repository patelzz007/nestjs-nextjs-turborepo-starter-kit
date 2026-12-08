---
title: "ADR 038: The Mobile App Drawer"
description: The Expo app's (app) group gets a left drawer — a custom Reanimated panel over a scrim, opened from a quiet corner button or an edge swipe — holding the account, the tabs and the screens under Settings.
order: 168
author: Platform Team
category: Architecture decisions
date: 1791504000000
lastUpdated: 1791504000000
editedAt: 1795627920000
coverImage: /images/covers/adr/038-mobile-app-drawer.webp
tags:
  - adr
  - mobile
  - ui
  - navigation
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Partially current |
| Supersedes | — |
| Superseded by | [ADR 046](046-mobile-app-shell-and-page-header.md) (in part) |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

Accepted (2026-10-09). Implemented (2026-10-09). Amended (2026-10-10): the scrim blurs the app — see\
"Blurred scrim" below. **Partly superseded (2026-10-12) by** [**ADR 046**](046-mobile-app-shell-and-page-header.md)**:**\
the menu button now leads the app shell's page header (with back deeper in a stack); the "no top\
bar / quiet corner button" decision below is history.

## Context

The floating tab bar (ADR 036) covers the main destinations (four at first; five since ADR 048 added Analytics). The account and preference\
screens (Security, Signed-in devices, Appearance, App lock) were two taps deep under Settings, and\
the product wanted a drawer menu that slides in from the left. There must be no top bar. The app\
must keep running in Expo Go, and every colour must come from the tokens (ADR 030).

## Decision

- **A custom drawer, not** **`expo-router/drawer`****.** `src/components/drawer.tsx` is a presentational\
panel over a `--scrim`, animated by Reanimated with `PANEL_SPRING` (critically damped, clamped\
and following Reduce Motion). Gestures use React Native's `PanResponder`: a drag from the left\
edge opens the drawer, and a leftward drag on the panel closes it. The release rules are pure\
functions in `drawer-gesture.ts`. The drawer also closes from the scrim, the Android back button\
and the screen reader's escape gesture. While it is open, the app underneath is hidden from\
screen readers and the panel is `accessibilityViewIsModal`. No navigation dependency is added.
- **Opened from a quiet corner button, with no top bar** (since ADR 044, rendered once by the `(app)`\
layout, not by each screen). `Screen` takes a `cornerAction`: a 44pt\
round button fixed at the top-left. It uses the page's own background colour, slightly\
translucent, with a hairline border and no shadow, so it reads as part of the page. Content\
scrolls under it, and the screen title moves over to sit beside it. Each tab's first screen\
passes `useAppMenuAction()`. The edge swipe works only on a tab's first screen, because deeper\
in a stack that edge means "back".
- **Open state lives in a feature store** (`src/features/app-drawer`, ADR 023), provided by the\
`(app)` layout. Signing out unmounts the layout, so the drawer starts closed next time.
- **Contents** (`src/features/navigation/app-drawer.tsx`, menu data in `drawer-destinations.ts`):

  - A solid `primary` account header with the avatar (inverse tone), the name in Bricolage, the\
  email and "Edit profile".
  - Below the header, a plain list on the panel's card surface, with no tiles or cards:

    - The tabs (five since ADR 048), with no dividers between them.
    - An "Account" section (Security, Signed-in devices) and a "Preferences" section\
    (Appearance, App lock, each showing its current value).
    - Each section opens with a full-width divider and a tone dot before its title (blue and\
    violet), the same section marker the web sidebars use (`packages/ui`\
    panel-sidebar-section-header).
    - The current screen's row is a solid `primary` capsule, inset from the panel's edges: slate\
    with white text in light mode, white with slate text in dark mode. This matches the web\
    sidebars' active row and the selected tab.
  - A destructive "Sign out" row below a divider, and the app version.
  - Tabs are switched to. Other screens are pushed onto their tab's stack.
  - Two-factor authentication is reached through Security, because its own route is an\
  enrollment flow.
- **One sign-out flow.** `useSignOutConfirmation()` and `SignOutDialog` (`src/features/auth`) serve\
both Settings and the drawer, with the same wording and pending state.
- **Tabs reset when left** (`popToTopOnBlur`), and the Settings stack always has Settings as its\
first screen (`unstable_settings.initialRouteName`). Coming back to a tab shows its first screen,\
and a sub-screen opened from the drawer goes back to Settings.

## Alternatives

- **`expo-router/drawer`** **(React Navigation drawer):** native-quality gestures for free, but it adds\
`react-native-gesture-handler` and `@react-navigation/drawer`, and its chrome must be restyled to\
the tokens. Chosen against so the app keeps full control of the look.
- **A top bar with a menu button:** rejected by product, no top bar.
- **A menu button beside the floating tab bar:** tried, but the product wanted it at the top.

## Consequences

- `PanResponder` gestures run on the JS thread (the panel itself animates on the UI thread). Under\
heavy JS load a drag can lag. Moving to `react-native-gesture-handler` later only changes\
`drawer.tsx`.
- Gestures are covered by unit tests of `drawer-gesture.ts`, not by simulated touches. Check\
swipes on a device, on iOS and Android.

## Blurred scrim (amendment, 2026-10-10)

- Behind an open drawer the app is **blurred** as well as dimmed: an `expo-blur` `BlurView`\
(included in Expo Go, installed with `npx expo install`) with the `dark` tint at intensity 18,\
under the `--scrim` dim, which drops to 25 % since the blur already sets the app back.
- The blur follows the panel's progress, differently per platform:

  - **Android fades a fixed blur** (the wrapper's opacity follows the progress). Changing the blur\
  radius every frame is too slow there; fading is a cheap alpha change.
  - **iOS animates the intensity** (Reanimated animated props, starting from 0). iOS renders a blur\
  inside a view with alpha below 1 incorrectly, so it cannot be faded.
- `DrawerBlur` is memoized and its props never change while mounted. Every render of expo-blur\
re-sends its JS `intensity` to the native view, overriding the animated value for a frame — which\
showed as a flash of blur when the drawer started closing. Jest cannot reproduce that native\
override (Reanimated's Jest fallback re-applies animated values after each render), so it is\
checked on a device.
- It is mounted only from the moment the drawer opens (or an opening edge drag starts) until a\
close has settled, so a closed drawer keeps no blur view rendering behind the app.
- **A settled-closed drawer is not displayed** (amended 2026-10-12). From the same moment, the\
panel and the scrim carry `hidden`. Before this, "closed" was only the panel's animated\
`translateX`. Reanimated keeps an animation's resting values on the UI thread and copies them\
back into React later (`FORCE_REACT_RENDER_FOR_SETTLED_ANIMATIONS`, on by default in 4.x), so a\
React re-render of the resting panel could re-apply an older resting value — the open one. A\
theme change does exactly that: Uniwind re-renders the panel for its theme colours. The closed\
drawer then showed fully open and ignored every touch, because its `pointerEvents` followed the\
real, closed state. With "closed" held in React state, no re-render can bring the panel back.
- Android blurs only with an explicit method: the app sits in a `BlurTargetView` the `BlurView`\
reads, with `dimezisBlurViewSdk31Plus` — a real blur on Android 12+, the dim alone on older\
versions, where the blur is too slow.
- Under Jest, `expo-blur` is a boundary stand-in (`test/expo-blur-mock.tsx`): plain views, so the\
real Reanimated and drawer code run. The blur's look is checked on a device.

## Menu from JSON, nested and gated by capability (amendment, 2026-11-05)

- The drawer's entries live in `apps/mobile/src/features/navigation/mobile-drawer-items.json`, in the\
**same menu model as the web sidebars**: `SidebarMenuDataSchema`, `compileMenu`,\
`applyMenuAuthorization` and `filterCompiledSidebarMenu` moved from `packages/client` (and the admin\
app) to `@workspace/shared` (`lib/navigation-menu`), framework-free, so React and React Native run one\
implementation. `packages/client` re-exports them, so web imports are unchanged.
- **Nesting.** An item with `url: ""` is a branch: its row folds its children open in place (a chevron,\
announced expanded or collapsed). Children sit in a `DrawerSubmenu` with a vertical line down their\
left, like the web sidebars' nested lists, one step further in per level, up to **six levels**\
(`MAX_DRAWER_DEPTH`). A branch holding the screen on show starts open.
- **Authorization.** Requirements are kept by route in `MOBILE_DRAWER_AUTHORIZATION` (compile-checked\
`PERMISSION.*`, mirroring each screen's API route, as admin does): pull requests need GitHub READ, the\
token READ and UPDATE, servers SERVER\_METRIC LIST. The session's capabilities come from\
`GET /auth/permissions` (`SessionCapabilitiesProvider` in the app shell), which also backs the app's\
`useAuthorization()` / `<Can>` (`features/authorization`, the web API over the shared\
`createAuthorizationChecker`). Until they load, or when they cannot, everything gated is hidden (fail\
closed). The API still checks every request.
- **Feature flags** (`developer-tools` in development builds, `github-pull-requests` unless the server\
has them off) replace the earlier API probes (GitHub account, operations overview).
- Everything the JSON names (routes, Lucide icon names in `drawer-icons.ts`, sections, flags, depth,\
branch vs screen) is checked when the module loads, so a typo fails at start-up rather than hiding an\
entry. The command palette lists the same filtered entries, branches unfolded.
- Branch titles are the JSON's English titles; screens keep their translated headings.
