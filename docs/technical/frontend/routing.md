---
title: Frontend Routing — URL Conventions
description: URL conventions shared by the web, admin and merchant apps, where each app's routes live, how cross-app links (emails, invites) stay in sync, and how the sidebar's active item follows the URL.
order: 72
author: Platform Team
category: Frontend
date: 1790899200000
lastUpdated: 1791763200000
editedAt: 1795628760000
coverImage: /images/covers/technical/frontend/routing.webp
tags:
  - routing
  - navigation
  - sidebar
  - nextjs
---

URLs are part of the product: they drive the sidebar's active item, breadcrumbs, route\
authorization, the proxy, the command palette, and links in emails. These rules keep them\
consistent across the three Next.js apps.

## Conventions

| Rule | Example |
| --- | --- |
| Plural, kebab-case nouns | `/merchants/store-requests`, never `/product` or `/storeRequests` |
| CRUD shape | list `/x` · create `/x/new` · detail `/x/[id]` · edit `/x/[id]/edit` |
| A section owns a prefix | Sidebar parent "Merchants" is `/merchants`; its children live under it |
| Parent URL = section prefix | never a child's URL (the parent must prefix-match every child) |
| No duplicate menu URLs | two enabled items never share a URL — one exception: a section's "All …" leaf may share the section prefix, because parent rows only expand/collapse (the deeper leaf wins the highlight) |
| Section index | exists — a page, or a redirect to its default child (`/settings` → `/settings/billing`) |
| Detail pages in the path | `/merchants/[tenantId]`; query strings only for in-page selection or filters (`?key=`, `?page=`), declared with `defineUrlState` and read with `useUrlState`, never mirrored into `useState` ([List queries §7](../api/list-queries.md)) |
| Personal vs configuration | `account` = the signed-in user's profile, password, 2FA, sessions; `settings` = org / platform configuration |
| Every page has a loading boundary | its own `loading.tsx` shaped like the page, or an inherited one that genuinely fits; a page whose skeleton must not leak to child routes sits in a route group (web `app/(landing)/` for `/`, admin `app/(panel)/(home)/` for the dashboard) — see [Loading skeletons](loading-skeletons.md) |

## Where routes live

- **Each app owns its routes** in `apps/<app>/lib/routes.ts` — typed static paths and builders\
(`ROUTES.users.detail(id)`). Every internal link, `router.push`, `redirect`, proxy list,\
route-authorization rule, palette entry and breadcrumb uses it — no hand-typed paths.
- **Links are type-checked.** `typedRoutes` is on in all three apps, so a literal `href`, `redirect` or `router.push`\
to a page that doesn't exist stops compiling. `typecheck` runs `next typegen` first. A path known only at runtime (menu\
data, `returnTo`, one built from `APP_LINKS`) goes through `appRoute()` from `@workspace/client/lib/navigation/app-route`:\
the compiler can't see those, so the route-coverage tests hold them to real pages. Never cast a path to `Route`.
- **Navigation in code goes through** **`useProgressRouter`** (`@workspace/client/lib/navigation/use-progress-router`),\
never `useRouter` from `next/navigation` (lint rejects it everywhere but the wrapper). It is the App Router's own router\
with `push` and `replace` starting the top progress bar first. Each app's root layout mounts `AppNavigationProgress`\
(`@workspace/client/lib/navigation/navigation-progress`): the kit's `NavigationProgressProvider`\
(`packages/ui/src/components/navigation-progress.tsx`) starts the bar on any same-origin link click and on back/forward,\
and the App Router side completes it when the new path or query commits. The bar waits 120 ms before it shows, so a\
prefetched page never flashes it; it is decorative (`aria-hidden`), and the page's `loading.tsx` is what a screen reader hears.
- **The sidebar** stays data (`*-sidebar-menu.json`) with the same URLs; guard tests in each app\
fail when an enabled menu URL has no page, two enabled items share a URL, or a child is not\
under its parent.
- **Paths that cross an app boundary** — the API builds them into emails and invite links — live\
once in `@workspace/shared` `APP_LINKS` (`packages/shared/src/app-links.ts`), and the apps'\
`routes.ts` reuse those constants. Rename such a page and both change together.
- **Breadcrumbs** come from the sidebar menu (`resolveSidebarMenuTrail`); below the deepest menu\
match, each app's `resolvePage` decides which URL segments are real pages (a segment with no\
page of its own produces no crumb; the merchant's `/rewards/<id>/edit` reads Rewards › Reward ›\
Edit reward because `/rewards/<id>` is the reward's own page). A data-driven page names its final crumb with\
the breadcrumb context's `setTailLabel(name)`; labels are scoped to the pathname they were set on.\
When the page's data has no entity name, its static crumb label matches the page heading (web's\
wallet claim page reads `My Wallet › Show at checkout`), and back links use the parent crumb's name.
- **Active sidebar item**: segment-aware prefix matching (`packages/ui/src/lib/sidebar/menu-view.ts`)\
— with the conventions above, the deepest matching item is the right one by construction.

## Per-app structure

- **web** — public: `/`, `/rewards/[rewardId]`, `/auth/*`. Signed-in shell under `/dashboard`\
(browse), `/dashboard/rewards/[rewardId]`, `/dashboard/wallet[/[claimId]]`,\
`/dashboard/activity`, `/dashboard/account`. The catalog on `/dashboard` and on `/` keeps its\
search, filters and page in the query string (`?search=&filter[city]=&filter[category]=&page=`);\
the wallet keeps its page there (`/dashboard/wallet?page=&cursor=`).
- **admin** — grouped by domain: `/analytics` (the platform dashboard; `?range=`, `?from=&to=`, `?interval=` — the shared `ANALYTICS_URL_STATE`, see [Analytics dashboards](analytics-charts.md); the old `/analytics/sales` redirects here), `/users` (+ `/[id]`, `/mfa-recovery`), `/merchants`\
(+ `/invites`, `/verification`, `/store-requests`), `/rewards/review` (+ `/[id]`), `/emails/{templates,log}`,\
`/geography`, `/catalog/{products,categories}`, `/settings/{billing,access}` (platform),\
`/account/{profile,security}` (personal). Full table: [Admin panel](admin-panel.md).
- **merchant** — org-scoped under `/tenants/[orgSlug]`: `dashboard`, `Reward` (`?status=live|review|drafts|ended`\
status tab — none opens the first tab with rewards; `new`, `[rewardId]` (the read-only reward page: offer, performance, details, and its edit / submit-for-review actions), `[rewardId]/edit` (the editor — viewing and editing are separate pages, never one form toggled read-only)), `redemptions` (`?page=`), `analytics`, `terminals` (POS terminal pairing), `api-keys` (`?status=` key filter), `settings` (tenant index:\
`team`, `locations`, `verification`), `account` (personal). Top-level entry points: `/` and `/account` resolve the tenant\
server-side; `/onboarding`, `/team-invite`, `/auth/*` (login, forgot-password, reset-password — the\
same paths as every app, from `APP_LINKS.auth`).

## Tenant and store context (merchant)

The merchant's tenant is the **tenant**; its **locations** are the tenant's stores.\
Each value has one owner:

| Value | Owner | Read it with |
| --- | --- | --- |
| Active tenant | The URL segment `/tenants/[orgSlug]` | `useTenantSlug()` (`useParams`), or the layout/page `params` on the server |
| Last opened tenant | `tenantSlug` cookie, written **only** by `OrgTenantBootstrap` in the org layout (a guard test enforces this), cleared on sign-out (`useMerchantLogout`) | Server entry routes: `/`, `/account`, the org layout's fallback redirect — always matched against the user's memberships first (`resolvePreferredMembershipSlug`); the proxy only accepts a canonical slug for the enrollment redirect |
| Accessible stores | TanStack Query `api.tenants.context` (server state, never copied into Zustand) | The tenant-context facade |
| Chosen store (`null` = all stores) | Zustand feature store `apps/merchant/features/tenant-context`, mirrored by its effect to that tenant's own `tenantLocationId.<orgSlug>` cookie (`Secure` on https origins, cleared on sign-out); the server keeps the cookie value only when it names a store the member may use. "All stores" is offered only to `ALL_LOCATIONS` members | `useActiveLocationFilter()`, `useMerchantLocation()`, `useTenantContextCommands()` |

- **Outside org routes** (`/auth/*`, `/onboarding`, `/team-invite`) there is no tenant in the\
URL: `useTenantSlug()` returns `undefined`, and org-relative links (`useTenantPath`)\
point at the entry pages, which pick the tenant on the server from the cookie.
- **Switching tenant** (sidebar switcher, `useSwitchTenant`) clears the store cookie and\
`router.push`es to the other tenant's dashboard. The tenant-context provider is keyed by the\
slug, so the new tenant starts with a fresh store.
- **The effective store is derived**, never stored (`resolveEffectiveLocationId`): a stored choice\
the member can still access wins; otherwise "All locations" when the member has more than one store,\
else their only store. While the stores are still loading, the stored choice is used as is.
- **No double fetch.** The org layout calls `loadServerLocationScope(orgSlug)` (cookie + tenant\
context, memoized per request) and seeds the provider with the cookie value and the context. Pages\
that prefetch (`analytics`, `redemptions`, `terminals`, `api-keys`) fetch with the same scope's\
`effectiveLocationId`. They pass the data as `LocationScopedPrefetch` (`{ locationId, data }`). The\
view seeds `initialData` only when that `locationId` equals the client's filter\
(`prefetchForLocation`). A page with URL state as well (`redemptions?page=`) binds the prefetch to\
both, `LocationScopedPrefetch<PrefetchedQuery<…>>`, and also checks the serialized URL state\
([List queries §7](../api/list-queries.md)). The store itself never moves\
into the URL. Server and client run the same derivation on the same inputs, so the\
first client render asks for the key the server filled.
- **Changing store needs no invalidation.** Every location-filtered query has `locationId` in its key.\
A new store is a new key and is fetched when needed; the previous store's entries stay cached, so\
switching back is instant.
- **Never a security boundary.** The cookie is client input. The server only checks that it is a UUID,\
and the API re-validates every `locationId` against the membership on every request. "All locations"\
sends no `locationId`, which the API resolves to the member's own stores (every store only for an\
all-stores member) — omitting the filter never widens a store-limited member's view.

## Server page guard and failed prefetches (web)

Every signed-in web page (everything under `/dashboard`, and `/hello`) calls\
`await guardWebPage("<its own path>")` (`apps/web/contexts/identity/lib/page-guard.ts`) before it fetches or\
renders. Without both session cookies (access + refresh) it redirects to\
`/auth/login?redirect=<path>`; the login route's proxy refresh restores a refresh-only session and\
sends the user back, and otherwise the login page returns the member to `<path>` once they sign in.\
Both the proxy and the login page accept a target only through `resolveWebPostLoginRedirect`\
(`apps/web/contexts/identity/lib/routes.ts`: the home page or a signed-in page, never another origin), falling\
back to `/dashboard`. The open-redirect rule itself is written once, in\
`@workspace/client/lib/navigation/auth-routes` (`resolveSafeRedirect`: one leading `/`, no backslash or control\
character raw or decoded, no `//host` after dot segments, never the `/auth` section; the result is normalized), and\
web, admin and merchant each pass only their allow-list; the same module's `AuthRouteClassifier` holds each app's\
auth / token / signed-in route table (plan item F-03). It runs per page, not in the layout (layouts do not re-render on client\
navigation), and it backs up the proxy rather than replacing it. A test scans `app/` and fails\
when a protected page lacks the call.

A web server page awaits its API calls with `Promise.allSettled` and passes each result to\
`settleServerQuery(result, { label, expected })` (`@workspace/client/lib/api/server-query-outcome`,\
shared with merchant, whose `lib/server/server-query-outcome.ts` adds `prefetchedDataOrUndefined`).\
A rejection that is not an `Error` is never treated as expected: it is rethrown with a synthetic `Error` as its cause.\
The page lists the failures it renders on purpose: `unauthenticated` (401, no access cookie) →\
`redirect(loginPath(path))`, `forbidden` (403) → the "Not available for your account" notice,\
`not-found` (404) → `notFound()`. Any other failure (API down, timeout, 5xx, a response that breaks\
its contract, or a status the page did not declare) is logged with the request label and rethrown,\
so `app/dashboard/error.tsx` (inside the shell), `app/error.tsx` or `app/global-error.tsx` (root\
layout) renders it with a retry and the error digest. A detail page validates its `[id]` with the\
endpoint's own input schema first, so a malformed id is a 404, not a server error. The URL-state\
list pages (`/`, `/dashboard`) keep the list convention instead: a failed prefetch is handed to the\
client, which refetches and shows its own error state ([List queries §7](../api/list-queries.md)).

## Route authorization (merchant)

Every page under `apps/merchant/app/tenants/[orgSlug]/` has exactly one entry in\
`ORG_PAGE_RULES` (`apps/merchant/lib/navigation/org-route-authorization.ts`): a `merchant:*`\
capability requirement, or `open` with a written reason (`/` redirect, `/account`). Each page\
calls `guardOrgPage(orgSlug, "<route>")` on the server before loading data and returns the\
access-denied state when the membership in that tenant lacks the capability, so typing a\
URL never bypasses what the sidebar hides. The command palette and pinned items filter through\
the same map, and the sidebar JSON must carry the same requirement for the same URL. A guard\
test fails when a page is added without a rule or without the guard call. Details:\
[Frontend authorization §5](../authorization/frontend.md).

Old URLs were removed without redirects (hard cut) when this standard was introduced.
