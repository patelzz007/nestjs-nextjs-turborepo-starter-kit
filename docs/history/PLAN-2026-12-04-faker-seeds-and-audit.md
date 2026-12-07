# Plan — 2026-12-04: pending work, extraction and simplification audit, RLS regeneration, seed gaps, `@kit/faker`

> Status: **PLAN ONLY — nothing here is implemented.** Waiting for the owner's green light and the answers to the open
> decisions (§8). Answers will be recorded in §9 before any code changes.

## 1. What is still pending

| # | Item | Where it stands | Size |
|---|---|---|---|
| P1 | **API e2e failures found today** (first run of the magic-link and social e2e specs) | ✅ Fixed (D1): 801 / 802 API e2e and every browser suite green. Left: regenerate `docs/generated/openapi.json` once the owner has run `pnpm db:migrate` (the export boots against the dev database) | S |
| P2 | `@kit/api-client` + the client-side auth client (the last part of 8-8; also E6) | Not started. Design in §2.1 | L |
| P3 | 8-9 infrastructure kits: `@kit/outbox`, `@kit/jobs`, `@kit/cache`, `@kit/transaction-log`, `@kit/health`, `@kit/logging`, `@kit/reports`, `@kit/pg-backup` | Not started | XL |
| P4 | 8-10 `@kit/github` (REST client, wire schemas, caches, webhooks client) | Not started | L |
| P5 | 8-11 OOP/SOLID documentation sweep over the earlier 19 kits and the programme's app files | Not started | L |
| P6 | 8-12 full gate (format → showcase:generate → lint → typecheck → test → test:e2e → ci:local), coverage tables, the final report | Not started | M |
| P7 | Dev database: `db:migrate:create` applied the magic-link migration **without** its security SQL; the social-sign-in migration is generated but not applied | Owner runs `pnpm db:migrate` + seed | — |
| P8 | Follow-up from 8-0a: the `dist/` watchers of shared, messaging and api-client are redundant in `dev` | Noted, not done | S |
| P9 | Kanban "migration 2": drop the retired `KanbanColumn`, `KanbanConversionStage` and `KanbanTask.columnId` | Waiting on the board conversion being retired | S |
| P10 | Social sign-in: linking a provider from the phone (today the phone signs in only; linking is on the web) | Deliberate scope cut, can be added | S |

### 1.1 The e2e failures (P1)

| Failure | Root cause | Fix |
|---|---|---|
| `GET`/`POST /auth/social/return` answer 500 | The response-contract interceptor refuses a route with no contract; a redirect has none | `@SkipEnvelope()` on both, add both to the reviewed pass-through list (`openapi-document.e2e-spec.ts`) and to `docs/technical/api/response-contracts.md` |
| OpenAPI: the Apple form-post route is undocumented | `@ApiExcludeEndpoint()` on it | Document it (operation + body); regenerate `docs/generated/openapi.json` (`openapi:export`) |
| Social link test: `403 RESTRICTED_SESSION` | The test signs up a fresh account, whose session is restricted until the email is verified | The test verifies the email first (as other e2e specs do with `markSeedUserEmailVerified`) |
| Magic-link redeem answers 500: `identifySubject() must be called inside a TrackAuthFlow method` | The redeem handler identifies the subject without the `@TrackAuthFlow` decoration the login flow has | Decorate (or route through the same tracked step as the password) and add a unit test that fails without it |
| Magic-link "unknown email answers like a known one" | Follows from the 500 above (the known one failed) | Re-check after the fix |
| Seed crash (fixed today, not yet re-verified end to end) | Both kits' seed builders refused a used / completed row older than its lifetime | Fixed at the kits with regression tests; needs the e2e re-run |

## 2. Audit — what we can extract into standalone packages

Method: every folder of `apps/api/src`, `apps/*` and `packages/*` measured (lines of non-test source) and checked for
which `@kit/*` it already delegates to. This is a structural survey, not a line-by-line read of 137k lines; §8 asks
whether a line-by-line audit document is wanted.

### 2.1 Already planned (8-8 to 8-10)

| Candidate | Today | Lines | Notes |
|---|---|---|---|
| `@kit/api-client` | `packages/api-client` (transport, refresh, breaker, rate-limit, router) | 3.6k | Every file imports the product's `@workspace/shared`, so only the generic engine can move (breaker, token store, refresh cooldown and single flight, response-contract parsing, rate-limit reading, typed query/mutation definitions over a protocol object). The router stays product-side and re-exports |
| `@kit/outbox`, `@kit/jobs` | `platform/infrastructure/outbox`, `jobs` + `@kit/messaging` | 1.3k | Planned |
| `@kit/cache` | `platform/infrastructure/cache` | 0.9k | Planned |
| `@kit/transaction-log` | `platform/infrastructure/transaction-log` | 0.7k | Planned |
| `@kit/logging`, `@kit/health` | `platform/infrastructure/logging`, `operations/infrastructure/probes` | 0.7k | Planned |
| `@kit/reports` | `reporting/infrastructure` (CSV / PDF / XLSX streaming, fonts) | 2.8k | Planned; the analytics report stays |
| `@kit/pg-backup` | `operations/infrastructure/backup` | 0.6k | Planned |
| `@kit/github` | `integrations-github/infrastructure/github-api` | 3.6k | Planned |

### 2.2 New candidates found by this audit

| Candidate | Today | Lines | Why it is generic |
|---|---|---|---|
| `@kit/http` additions (or `@kit/request-meta`) | `platform/infrastructure/http`: `client-ip.ts` (trusted-proxy parsing), `user-agent.ts`, `edge-location.ts`, `ip-classification.ts` | 0.6k | No product vocabulary; every API needs them |
| `@kit/outbound-guard` (SSRF) | `http/outbound/guarded-http-client.ts`, `outbound-target-policy.ts` | 0.35k | An SSRF-safe HTTP client: generic, security-critical, worth one tested home |
| `@kit/lifecycle` (or into `@kit/core`) | `platform/infrastructure/lifecycle/graceful-shutdown.ts` | 0.1k | Generic shutdown ordering (ADR 095) |
| `@kit/request-context` (or into `@kit/core`) | `platform/infrastructure/context` (request context, correlation id, work correlation) | 0.4k | Generic AsyncLocalStorage context |
| `@kit/messaging` addition | `platform/infrastructure/redis/redis-broadcast-channel.ts` | 0.1k | A generic broadcast channel |
| `@kit/core` additions | `utils/map-with-concurrency.ts`, `promise-timeout.ts`, `caught-error.ts` | 0.1k | Generic helpers (or replaced by Effect equivalents) |
| `@kit/seed-coverage` (or `@workspace/tooling`) | `scripts/db.ts` seed-coverage auditor + exemptions schema | — | Any Prisma/Postgres project can use "every table, every column seeded" |
| `@kit/notifications` | `contexts/notifications` (channel delivery, quiet hours, digests, suppression, preferences) | 12.6k | The engine is generic; the categories and templates are product. **Large** |
| `@kit/kanban` | `contexts/kanban` + its shared schemas | 4.6k | A complete feature module; only if other products want boards |
| `@kit/faker` | (new, §5) | — | Requested |

### 2.3 Frontend candidates

| Candidate | Today | Why |
|---|---|---|
| One auth-route classifier | Three copies: `apps/web/contexts/identity/lib/routes.ts`, `apps/admin/lib/auth-routes.ts`, `apps/merchant/contexts/identity/lib/routes.ts` | Same job (auth pages, token pages, protected prefixes) written three times; today's work had to edit all three |
| One safe post-login redirect check | Admin's `resolveSafeAdminRedirect` (decodes, rejects control characters and backslashes) vs merchant's lighter `isAllowedMerchantPostLoginRedirect` | Security logic should exist once, at the strictest level |

## 3. Audit — what we can simplify

| # | Simplification | Where | Gain |
|---|---|---|---|
| S1 | Derive the API router from `apiContract` instead of hand-writing 1,280 lines of `defineQuery`/`defineMutation` | `packages/api-client/src/router.ts` | Most of the file disappears; only real overrides stay |
| S2 | Drop the `admin*`/`merchant*` procedure variants if every request already sends `X-Client-Type` (the auth provider's `useApi` does) | router + `LoginForm` + magic-link/social hooks | Fewer procedures; to verify server-side callers first |
| S3 | One auth-route classifier + one redirect-safety function (§2.3) | three apps | One place to change; consistent security |
| S4 | Table-driven identity errors | `identity.errors.ts` (856 lines of near-identical classes) | Shorter, one pattern |
| S5 | Seed data through factories + `@kit/faker` | `apps/api/prisma/seed` (79 files, 18.5k lines of hand-written values) | The point of §5–§6 |
| S6 | Remove the committed temp folder `apps/mobile/.showcase-test-Ut3Ffx/` (1.7k-line `feature-index.ts` and friends) | mobile | Dead files in git |
| S7 | Kanban migration 2 (P9) | schema + seed exemptions | Two dead tables and a dead column |
| S8 | `system-operation.registry.ts` (1,192 lines) built from per-context declarations | API | Each context owns its operations |
| S9 | `dist/` watchers in `dev` (P8) | turbo | Fewer processes |

## 4. Answers to the two questions

### 4.1 "If I delete the RLS `.sql` files, will they be regenerated?"

**Yes.** `pnpm --filter @workspace/api db:generate-security` renders every file from the TypeScript in
`apps/api/prisma/security` and writes them, whether or not they exist:

| File | Content |
|---|---|
| `prisma/rls/01-roles.sql` | Roles, and which ones the applying login may `SET ROLE` to |
| `prisma/rls/02-functions.sql` | Helper functions |
| `prisma/rls/03-triggers.sql` | Triggers (change capture, guards) |
| `prisma/rls/04-policies.sql` | Every table's policies |
| `prisma/rls/05-grants.sql` | Privileges |
| `prisma/rls/manifest.json` | What a correctly secured database looks like (for the security doctor) |

`pnpm db:check-security` (run in CI) fails when the committed files differ from what the TypeScript renders, so a
deleted or hand-edited file is caught. To apply them to a database: `pnpm db:security` (generate + apply) or
`db:apply-security`. The source of truth is the TypeScript; never edit the SQL by hand.

### 4.2 "Which migrated tables have no proper seeder?"

The automated check `db:check-seed-coverage` (CI step `e2e:seed-coverage`) **passed today**: after `db:seed`, every
table has rows and every nullable column is filled in at least one row, apart from reviewed exemptions in
`apps/api/prisma/seed/coverage-exemptions.ts`:

| Exemption | Tables / columns | Real gap? |
|---|---|---|
| Empty table | `KanbanColumn`, `KanbanConversionStage` | No: retired by the board split; drop them (P9) |
| Always-null column | `KanbanTask.columnId` | No: retired; drop it (P9) |
| Never soft-deleted (`deletedAt`/`deletedBy` always null) | 60+ append-only or status-ended tables (audit logs, outbox, consents, ops samples, …) | No: structural |
| New today | `MagicLinkToken`, `SocialIdentity`, `SocialSignInAttempt` | Seeded |

So by the repository's own definition **no migrated table lacks a seeder**. What the check does not judge is
*quality*: how many rows, whether every enum value and state appears, whether values look real. §6 adds that as a
second check: every enum value present, every status a row can be in present, and a minimum row count per table.

## 5. `@kit/faker` — a FakerPHP-equivalent in TypeScript with Effect

### 5.1 Goals

| Goal | How |
|---|---|
| FakerPHP's surface | The same providers and formatters (§5.3), the `unique()`, `optional()` and `valid()` modifiers, `seed()` |
| Deterministic | Every generator draws from Effect's `Random` service. A seed gives the same data every run (stable reseeds, reproducible tests) |
| Effect inside, easy outside | Generators are `Effect`s needing `Faker` (locale data + `Random`). A synchronous façade (`createFaker({ seed, locale })` → `faker.person.firstName()`) runs them, because seed scripts are imperative |
| Generic | No NestJS, Prisma or product imports; runs on Node, Bun, Deno and edge (no `node:` APIs), so any TS backend can use it |
| Locales as data | One JSON file per locale per provider (the owner's i18n rule), typed and validated with Zod at load; a locale falls back to `en_US` for anything it lacks |
| Strict rules | No `any`/`unknown`/casts; 100% on all four metrics; `**Design:**`, `**How to use:**`, `**Where to use:**` docs; tests in `__tests__/` |

### 5.2 Design

| Part | Shape |
|---|---|
| `Faker` service | `Context.Tag` holding the locale data and modifiers state; `Faker.layer({ locale, seed })` builds it with `Random` seeded |
| Base | `numberBetween`, `randomDigit`, `randomFloat`, `randomElement(s)`, `shuffle`, `numerify` (`###`), `lexify` (`???`), `bothify`, `asciify`, `regexify` (a small regex generator, no backtracking) |
| Providers | One module per provider (§5.3): pure functions `(…) => Effect<A, never, Faker>` |
| Modifiers | `unique(gen, { maxRetries })` keeps a per-generator seen-set and fails with `UniqueExhaustedError` (a tagged error); `optional(gen, weight, default)`; `valid(gen, predicate, { maxRetries })` |
| Façade | `createFaker()` returns plain synchronous functions (`Effect.runSync` over the built layer); a Promise façade is not needed (nothing is async) |
| Formats | `"{{firstName}} {{lastName}}"`-style templates in the locale data, as FakerPHP does, resolved by a template engine |
| Package | `packages/faker` → `@kit/faker`, MIT, `"private": true` until published (P4 decision pattern) |

### 5.3 Providers to port (FakerPHP's list)

| Provider | Formatters (main ones) |
|---|---|
| Base | randomDigit(NotNull), randomNumber, randomFloat, numberBetween, randomLetter, randomElement(s), shuffle, numerify, lexify, bothify, asciify, regexify |
| Lorem | word(s), sentence(s), paragraph(s), text |
| Person | title, titleMale/Female, name, firstName(Male/Female), lastName, suffix |
| Address | city, streetName, streetAddress, buildingNumber, secondaryAddress, postcode, state, stateAbbr, country, address, latitude, longitude |
| PhoneNumber | phoneNumber, e164PhoneNumber, imei |
| Company | company, companySuffix, catchPhrase, bs, jobTitle |
| Text | realText (Markov chain over a bundled public-domain text) |
| DateTime | unixTime, dateTime(Between/InInterval/ThisCentury/Decade/Year/Month), date, time, iso8601, dayOfWeek, monthName, year, timezone, amPm |
| Internet | email, safeEmail, freeEmail, companyEmail, userName, password, domainName, tld, url, slug, ipv4, localIpv4, ipv6, macAddress |
| UserAgent | userAgent, chrome, firefox, safari, opera, msedge |
| Payment | creditCardType, creditCardNumber (Luhn-valid), creditCardExpirationDate, iban (valid check digits), swiftBicNumber |
| Color | hexColor, safeHexColor, rgbColor, rgbCssColor, rgbaCssColor, colorName, safeColorName, hslColor |
| File | fileExtension, mimeType (no file writing: a backend library must not touch the disk) |
| Image | imageUrl (placeholder URLs; no downloading) |
| Uuid | uuid (v4; v7 too, since the repository uses v7 ids) |
| Barcode | ean13, ean8, isbn10, isbn13 (valid check digits) |
| Miscellaneous | boolean, md5, sha1, sha256, locale, countryCode, countryISOAlpha3, languageCode, currencyCode, emoji |
| Biased | biasedNumberBetween |
| HtmlLorem | randomHtml |
| Version | semver |
| Locale-specific | e.g. `ms_MY`: MyKad number, Malaysian phone formats, states; `en_US`: SSN-like ids. Scope per §8 |

### 5.4 Phases

| Phase | Work | Done when |
|---|---|---|
| F0 | Package skeleton, `Faker` service, seeded `Random`, Base provider, modifiers, façade | 100% tests; same seed → same output asserted |
| F1 | Lorem, Person, Address, PhoneNumber, Company, Internet, DateTime, Uuid, Miscellaneous (the providers the seeds need) + the chosen locales | 100%; Zod-validated locale data |
| F2 | Payment, Barcode, Color, File, Image, UserAgent, Text, Biased, HtmlLorem, Version | 100% |
| F3 | Remaining locales (scope per §8) | Every locale passes the same data-shape tests |
| F4 | README, docs guide, changeset, `ci.yml` filter | Docs check green |

## 6. Seeds on faker

| Step | Work |
|---|---|
| D1 | A seed `Faker` built once in `prisma/seed.ts` with a fixed seed; passed to every seed module |
| D2 | Replace hand-written *content* (names, addresses, phone numbers, company names, descriptions, amounts, timestamps, free text) with faker calls, module by module (79 files) |
| D3 | **Keep fixed** what must stay fixed: the demo accounts and their passwords (e2e, quick sign-in), the superadmin and its GitHub link (never overwritten), reference data that is real (countries, currencies, permissions, roles, feature-flag catalogue, kanban stages), and every id the e2e specs reference |
| D4 | Add the quality check from §4.2: every enum value, every lifecycle state, a minimum row count per table |
| D5 | Seed-coverage, e2e, browser e2e and the full gate green |

## 7. Order of work proposed

| Order | Work | Why first |
|---|---|---|
| 1 | P1 e2e fixes | Bugs in shipped code; small |
| 2 | `@kit/faker` F0–F2 | Owner's new priority; independent of the kit programme |
| 3 | Seeds on faker (D1–D5) | Needs F1 |
| 4 | Simplifications S6, S3, S2 (small, high value) | Cheap wins |
| 5 | P2–P5 (api-client, infra kits, github, docs sweep), then the §2.2 candidates the owner picks | The rest of the programme |
| 6 | P6 full gate and report | Once, at the end |

## 8. Open decisions (the grilling)

Asked in the conversation on 2026-12-04; the answers are §9. They override §2–§7 where they differ.

## 9. Decisions (owner, 2026-12-04)

| # | Question | Decision |
|---|---|---|
| D1 | The e2e bugs (P1) | **Fix now**, before anything else (root cause + regression tests) |
| D2 | Faker's home | `packages/faker` → **`@kit/faker`** |
| D3 | Faker scope | **Full parity with FakerPHP, including every locale (~70)** |
| D4 | First locales | **`en_US`, `ms_MY`, `en_MY`** (multi-ethnic Malaysian names) |
| D5 | Locale data source | **Our own data — not FakerPHP's.** Built from **public-domain / open datasets** (census name lists, government postcode and place data, GeoNames CC-BY, …) plus curation; every source and licence in `packages/faker/SOURCES.md` |
| D6 | Downloads | **Allowed**: fetch open datasets, keep only what is needed, record source + licence |
| D7 | Thin locales | When a locale has no good open data for a provider, **fall back to `en_US`** for that provider; each locale's gaps listed in the README |
| D8 | API style | **Effect-first + a synchronous façade** (`createFaker()` → `faker.person.firstName()`) |
| D9 | Determinism | **Random on every reseed.** Only these are constant: the **KL and Malacca branches**, the **merchant tenant that owns them (name, slug) and its merchant users**, every **login credential** of the demo accounts, and the **admin and superadmin** accounts |
| D10 | Kept hand-written | **Demo accounts + passwords**, **real reference data** (countries, currencies, permissions, roles, feature-flag catalogue, kanban stages), **the superadmin and its GitHub link** (never overwritten) |
| D11 | E2E stability | **API and browser e2e become independent of seed data**: each suite creates the rows it needs through factories; only the fixed demo logins come from the seed |
| D12 | Seed volume | **More: 5–10× today's rows** (realistic lists, pagination, charts) |
| D13 | New extraction candidates | **All except kanban**: request meta (`client-ip`, `user-agent`, `edge-location`) into `@kit/http`, the SSRF-safe outbound client, graceful shutdown + request context, the seed-coverage auditor, the **notifications engine** |
| D14 | Simplifications | **All four**: router derived from `apiContract` + drop the redundant client-type variants; one auth-route classifier + one strict redirect check; table-driven identity errors + the operations registry built per context; delete the committed `apps/mobile/.showcase-test-Ut3Ffx/` + kanban migration 2 |
| D15 | Kanban migration 2 | **Safe to remove** the conversion (`db:kanban-convert`) and drop `KanbanColumn`, `KanbanConversionStage`, `KanbanTask.columnId` |
| D16 | Line-by-line audit | **Yes**, one section per bounded context / package, as its own deliverable |
| D17 | Order | **1.** e2e fixes → **2.** the line-by-line audit, listing everything we can build and simplify → **3.** `@kit/faker` → **4.** seeds on faker (+ e2e independence) → **5.** simplifications → **6.** the rest (api-client, 8-9 infra kits, `@kit/github`, the new candidates, docs sweep) → **7.** full gate and report |

### 9.1 Consequences for §5–§7

- §5.3 "Locale-specific" covers every FakerPHP locale; §5.4 phase F3 becomes "all ~70 locales from open data, with
  `en_US` fallbacks", and F1 ships `en_US`, `ms_MY` and `en_MY` first.
- §6 D3 shrinks to the constants of D9/D10; everything else (other tenants, customers, rewards, claims, content,
  timestamps, amounts) is generated, at 5–10× volume.
- §6 gains **D6: e2e independence** — API e2e and Playwright suites build their own rows (factories shared with the
  seed where it makes sense), so a random reseed never breaks them.
- §7 is replaced by D17.

## 10. Detailed implementation plan (replaces §5.4, §6 and §7 where they differ)

Effort: S < ½ day · M ≈ 1 day · L ≈ 2–3 days · XL ≈ a week or more of working sessions. Every step ends with its own
scoped checks (typecheck, lint, tests at 100%, docs); the full gate runs once, in step 7.

### Step 0 — Close the e2e fixes (now possible: the owner migrated and seeded)

| # | Task | Done when | Effort |
|---|---|---|---|
| 0.1 | `pnpm --filter @workspace/api openapi:export` against the migrated dev database (reads only; writes `docs/generated/openapi.json`) | The file names the social routes and the Apple form post | S |
| 0.2 | `ci:local --e2e-only` once more | 802 / 802 API e2e, every browser suite green | S |

### Step 1 — Line-by-line audit (D16)

| # | Task | Detail | Output | Effort |
|---|---|---|---|---|
| 1.1 | Audit template | Per unit: purpose, size, kits it uses; findings in 8 categories: **extract**, **simplify**, **duplicate**, **dead code**, **rule breaks** (`any`/`unknown`/casts/`typeof`/`as const`/numeric indices/suppressions), **tests & coverage gaps**, **security**, **performance** (N+1, missing indexes, unbounded queries) | `docs/history/AUDIT-2026-12-04.md` skeleton | S |
| 1.2 | Mechanical scans first | Rule-break greps, unused exports, files over 600 lines, functions over 80 lines, duplicate blocks across apps, imports that cross context boundaries | A scan table at the top of the audit | S |
| 1.3 | API contexts (24) | identity, notifications, tenancy, authorization, operations, integrations-github, rewards, reporting, feature-flags, kanban, files, pos, claims, webhooks, reference-data, referrals, audit, tiers, payments, catalog, docs-publishing, privacy, saved-views + `platform/*`, `config`, `bootstrap`, `prisma` (schema, security, seeds) | One section each, findings as `file:line` | XL |
| 1.4 | Frontend apps | web, admin, merchant, mobile, docs | One section each | L |
| 1.5 | Packages (52) | Every `@kit/*` and `@workspace/*`: is it generic, leaks product vocabulary, duplicates another kit | One section each | L |
| 1.6 | Other apps | analytics-consumer, load-runner, security-doctor (Go), server-agent | One section each | M |
| 1.7 | Backlog | Every finding merged into one table: id, finding, proposal, effort, risk, depends on | Backlog for the owner to approve, reject or defer per row | S |
| 1.8 | **Stop** | The owner reviews the backlog; approved rows join steps 4–5 | — | — |

### Step 2 — `@kit/faker` (D2–D8)

| # | Task | Detail | Done when | Effort |
|---|---|---|---|---|
| 2.1 | Package skeleton | `packages/faker` → `@kit/faker`; `package.json` (exports `.`, `./locales/*`), tsconfigs, vitest (100% thresholds), oxlint config, MIT `LICENSE`, `README.md`, `SOURCES.md`, `NOTICE` | Builds, lints, an empty test passes | S |
| 2.2 | Core | `Faker` service (`Context.Tag`) = locale bundle + seeded `Random`; `Faker.layer({ locale, seed })`; locale **fallback chain** (`en_MY → ms_MY → en_US`, `ms_MY → en_US`, every other → `en_US`); Zod schema per provider's locale data, validated at load; template engine for `"{{firstName}} {{lastName}}"` formats with weighted alternatives | Same seed ⇒ same output (asserted); a missing key falls back and says so in debug | M |
| 2.3 | Base provider | `numberBetween`, `randomDigit(NotNull/Not)`, `randomNumber`, `randomFloat`, `randomLetter`, `randomElement(s)`, `randomKey`, `shuffle`, `numerify` (`#`/`%`), `lexify` (`?`), `bothify`, `asciify` (`*`), `regexify` (a safe subset: classes, ranges, quantifiers, groups; no backtracking) | 100% | M |
| 2.4 | Modifiers | `unique(gen, { maxRetries })` with a per-generator seen-set and `reset()`; `optional(gen, { weight, default })`; `valid(gen, predicate, { maxRetries })`; tagged errors `UniqueExhaustedError`, `ValidExhaustedError` | 100% | S |
| 2.5 | Façade | `createFaker({ locale, seed? })` → grouped sync API (`faker.person.firstName()`, `faker.internet.safeEmail()`, …) and `faker.seed(n)`; built once with `Effect.runSync` over the layer | Every generator reachable both ways; tests run both | S |
| 2.6 | Data pipeline | `packages/faker/scripts/data/` — one fetcher per source (downloads into a scratch folder, never commits raw dumps), normalisers to the provider JSON shape, de-duplication, profanity / real-person filters, licence check; `pnpm --filter @kit/faker data:build <locale>` | Re-runnable; output committed as JSON per locale per provider | L |
| 2.7 | Sources (D5, D6) | **Wikidata** (CC0): given and family names by language and country, cities; **GeoNames** (CC-BY 4.0): places, states, postcodes, coordinates; **Unicode CLDR** (Unicode licence): country, language, currency, month and day names; **US Census / SSA** (public domain): US names and surnames; **USPS Pub. 28** (public domain): street suffixes; **Project Gutenberg** (public domain): per-language word lists and `realText` corpora; **data.gov.my** (open licence) where usable for MY. Each in `SOURCES.md` with licence and attribution | Every shipped list traceable to a source | — |
| 2.8 | First providers × first locales | `en_US`, `ms_MY`, `en_MY` (new: FakerPHP has no `en_MY`): **Person, Address, PhoneNumber, Company, Internet, Lorem, DateTime, Uuid (v4, v7), Miscellaneous** | 100%; data-shape tests per locale | L |
| 2.9 | Remaining providers | **Payment** (Luhn card numbers, IBAN mod-97, SWIFT/BIC), **Barcode** (EAN-8/13, ISBN-10/13 check digits), **Color**, **File** (extension, MIME; no disk writes), **Image** (placeholder URLs; no downloads), **UserAgent**, **Text** (`realText`, Markov chain), **Biased**, **HtmlLorem**, **Version** (semver) | 100% | L |
| 2.10 | Locale-specific providers | FakerPHP's per-locale extras, e.g. `ms_MY` MyKad number + bank/phone formats, `en_US` SSN-shaped ids, `de_DE` bank account, `en_GB` NHS-shaped number, `pt_BR` CPF/CNPJ with check digits, `zh_CN` id card; each with its checksum rule | 100% per locale | L |
| 2.11 | All ~70 FakerPHP locales (D3, D7) | In region batches: Europe (≈35), Asia-Pacific (≈18), Americas (≈9), Middle East & Africa (≈8); what open data lacks falls back to `en_US`, listed per locale in the README | Every locale passes the same shape tests; gaps listed | XL |
| 2.12 | Docs and registration | README (use, providers, locales, modifiers, determinism, Effect vs façade), `docs/technical/tooling/faker.md` (+ cover), changeset, `ci.yml` filter; runtime-agnostic, so **not** in `SERVER_ONLY_KIT_PACKAGES` | Docs check green | S |

### Step 3 — Seeds on faker (D9–D12) and e2e independence (D11)

| # | Task | Detail | Done when | Effort |
|---|---|---|---|---|
| 3.1 | Seed inventory | Classify all 79 modules of `apps/api/prisma/seed`: **fixed** (D9, D10), **generated**, **derived** (rows computed from others). Today's `prng.ts` / `deterministic-uuid.ts` are replaced by the faker seed | A table in the plan, approved | S |
| 3.2 | Fixed constants module | One `seed/constants.ts`: demo accounts + passwords, admin, superadmin (GitHub link never written), the KL + Malacca merchant tenant (name, slug), both branches, its merchant users; reference data stays where it is | Every e2e/demo login resolves to it | S |
| 3.3 | Seed faker | One `createFaker({ locale: "en_MY" })` per run, **random seed**, printed in the seed log so a run can be reproduced with `FAKER_SEED=…` (debugging only; not used by CI) | Two reseeds differ; the same `FAKER_SEED` reproduces one | S |
| 3.4 | Factories | `seed/factories/*` per aggregate (user, tenant, location, reward, claim, payment, notification, …): faker for content, every column filled, valid states only; reused by step 3.7 | 100% unit tests of the factories | L |
| 3.5 | Rewrite modules | Module by module, generated content via factories; keep order and relations; **5–10× rows** with counts in one `seed/volume.ts`; batch inserts (`createMany`, chunked) so the seed stays within a time budget (target ≤ 3× today's 1 m 55 s) | Seed passes; coverage check passes | XL |
| 3.6 | Seed quality check | Extend `db:check-seed-coverage`: every enum value present in its column, every lifecycle state present, a minimum row count per table (from `volume.ts`) | CI step fails on a regression | M |
| 3.7 | API e2e independence | Inventory the 121 API e2e specs (88 reference seed emails/slugs/ids); each spec creates its rows through the factories (writing as the owner, like the helpers) or the API; only the fixed logins remain shared | API e2e green on a freshly randomised seed, twice | XL |
| 3.8 | Browser e2e independence | The 13 Playwright suites (web, admin, merchant): fixtures that create their data through the API before each suite; only the fixed logins come from the seed | Browser e2e green on two different seeds | L |
| 3.9 | Docs | `docs/technical/database.md` seed section (fixed vs generated, volume, `FAKER_SEED`, quality check); seed README | — | S |

#### Step 3.1 — Seed inventory (done 2026-12-04)

| Class | Modules | Faker status |
|---|---|---|
| **Fixed** (D9, D10) | `users.ts` named accounts + passwords, `scenarios/platform-accounts.ts`, `tenants.ts` (KL + Malacca tenant, slug, branches, merchant users), `tenant-seed-ids.ts`, `reference-data.ts`, `geo-seed.ts` / `geo-dataset.ts` (pinned real data), `github-account-links.ts` (never touches the superadmin's real link) | Stay fixed |
| **Generated, on faker now** | `extra-users.ts` (names), `enterprise-dataset.ts` (names, phones, addresses, brands, descriptions, prices), `merchant-network-plan.ts` / `merchant-network.ts`, `analytics-history.ts`, `customer-account-age.ts`, `tokens.ts` and the session helpers (`rand`, `randInt`, `randomIpv4`) | ✅ faker (`seed-faker.ts`); `prng.ts` retired |
| **Generated, still hand-written** | `rewards.ts`, `products.ts`, `sample-platform.ts`, `notifications-demo.ts`, `kanban.ts`, `operations.ts`, `feature-flags.ts`, `webhooks.ts`, `email-delivery.ts`, `http-audit.ts`, `tenant-review-states.ts`, `account-security.ts`, `docs-publishing.ts`, `files.ts`, `own-profile.ts`, `rbac-demo.ts`, `payments.ts`, `inbox-*.ts`, `platform-records.ts`, `geo-demo.ts`, `saved-views.ts`, `signup-referrals.ts`, `social-sign-in.ts`, `device-sessions.ts` | ⬜ 3.4–3.5 (content to faker module by module) |
| **Derived** (computed from other rows) | `customer-tiers.ts`, `location-closure.ts`, `reward-lifecycle-states.ts`, `reward-checkout.ts`, `tenant-access.ts`, `memberships.ts`, `location-roles.ts`, `authorization-kernel*.ts`, `kernel-decision-audit.ts`, `rbac-audit.ts`, `audit-retention.ts`, `analytics-ingest.ts` | No content of their own |
| **Infrastructure** | `client.ts`, `helpers.ts`, `seed-log.ts`, `seed-guard.ts`, `seed-options.ts`, `require-row.ts`, `live-user.ts`, `deterministic-uuid.ts`, `coverage-exemptions.ts`, `stored-file-seed-writer.ts`, `reward-code-hashing.ts`, `referral-tokens.ts`, `tenant-encryption.ts`, `attributed-session.ts`, `lifecycle-correlation.ts`, `tenant-roles.ts`, `tenant-access-durations.ts`, `scenarios/index.ts` | — |

**Sequencing of 3.3 (random by default):** the API and browser e2e suites still read seeded values (88 of 121 API specs
name seed accounts, slugs or ids), so the seed stays driven by `--seed` (default 1) until 3.7 / 3.8 make the suites
independent; then the default becomes a random seed printed in the log. This is an ordering dependency of the plan,
not a deferral: flipping first would break CI.

### Step 4 — Simplifications (D14, D15) plus the audit rows the owner approves

| # | Task | Detail | Done when | Effort |
|---|---|---|---|---|
| 4.1 | Router from `apiContract` | `routerFromContract(apiContract, overrides)` derives every query/mutation (query keys from the contract path, so existing keys stay identical); only real overrides stay hand-written | Query keys snapshot unchanged; api-client 100% | L |
| 4.2 | Drop client-type variants | Verify every caller (browser `useApi`, server requests, mobile) already sends `X-Client-Type`; remove `admin*`/`merchant*` procedures and their branches in `LoginForm`, passkey, magic-link and social hooks | No variant left; tests updated | M |
| 4.3 | One auth-route classifier + strict redirect check | `createAuthRouteClassifier({ auth, token, protected })` and `resolveSafeRedirect` (admin's strict version) in `@workspace/client`; web, admin, merchant use them; their three copies go | One implementation; three apps' tests green | M |
| 4.4 | Table-driven identity errors | `identity.errors.ts` (856 lines) → a table of `{ class, code, status, message }` built by one factory; `instanceof`, codes and the status map unchanged | Same HTTP answers (dispatch + e2e) | M |
| 4.5 | Operations registry per context | Each context declares its system operations; the registry composes them | `db:check-security` byte-identical SQL | M |
| 4.6 | Delete the committed temp folder | Find what writes `apps/mobile/.showcase-test-*` into the app folder (root cause), make it write to the OS temp dir, move the folder out (no `rm -rf`), add a `.gitignore` guard | Folder gone; the writing test fixed | S |
| 4.7 | Kanban migration 2 | Remove `KanbanColumn`, `KanbanConversionStage`, `KanbanTask.columnId`, the `db:kanban-convert` command, code, tests, docs and seed exemptions; generated migration (check `migrate status` first); security SQL regenerated | Owner runs migrate; seed coverage green without the exemptions | M |

### Step 5 — The rest of the programme

| # | Task | Detail | Effort |
|---|---|---|---|
| 5.1 | `@kit/api-client` + auth client | Generic engine (breaker, token store, refresh cooldown + single flight, response-contract parsing, rate-limit reading, typed definitions over a protocol object) in the kit; `@workspace/api-client` keeps the product router and re-exports (66 importers unchanged); the auth client covers password, magic link, social redirect/callback, passkey ceremony, second factor | XL |
| 5.2 | 8-9 infrastructure kits | `@kit/outbox`, `@kit/jobs` (out of `@kit/messaging` + the app's retention and processors), `@kit/cache`, `@kit/transaction-log`, `@kit/health`, `@kit/logging`, `@kit/reports` (CSV / PDF / XLSX streaming, fonts), `@kit/pg-backup` | XL |
| 5.3 | 8-10 `@kit/github` | REST client, wire schemas, response and pull-request caches, webhooks client | L |
| 5.4 | D13 new kits | Request meta (`client-ip`, `user-agent`, `edge-location`, `ip-classification`) into `@kit/http`; `@kit/outbound-guard` (SSRF-safe client + target policy); graceful shutdown + request/correlation context (`@kit/core` or small kits); `@kit/seed-coverage` (the auditor + exemption schema + the step 3.6 checks); **`@kit/notifications`** (channel delivery, quiet hours, digests, suppression, preferences; categories and templates stay product-side) | XL |
| 5.5 | 8-11 documentation sweep | `**Design:**` / `**How to use:**` / `**Where to use:**` over the earlier 19 kits and the programme's app files; `docs:check` covers them | L |
| 5.6 | Small leftovers | P8 (`dist/` watchers in `dev`); P10 (linking from the phone) only if the owner wants it | S |

### Step 6 — Final gate and report

| # | Task | Done when |
|---|---|---|
| 6.1 | `pnpm run format` → `showcase:generate` → `lint` → `typecheck` → `test` → `test:e2e` → `ci:local` (`--skip-e2e` then `--e2e-only` if the dev servers hold the ports) | All green |
| 6.2 | Coverage table per workspace (all four metrics), the 9-phase table, `PROGRESS` + `IMPLEMENTATION` logs, `enhancements.md` rows ticked | Written |
| 6.3 | End-of-round report: what was built, problems found, own-ups, what is left, how to test on the frontend, ELI5 | Delivered |

### Rules that hold for every step

| Rule | Applies as |
|---|---|
| No commits or pushes; no `rm -rf` (moves to the scratchpad) | Always |
| The owner runs migrate and seed on the dev database | Steps 3 and 4.7 end with "please run" |
| Edits through Edit/Write only; no shell writes | Always |
| No `any` / `unknown` (except catch) / casts / `as const` / runtime `typeof` / numeric indices / suppressions | Always |
| Tests in `__tests__/`, 100% on all four metrics, docs on every function, class and method in kits | Always |
| No subagents | Always |
| Stop points | After step 1 (backlog approval); before any new lint exception, KMS/AWS work or a dependency downgrade |

### 9.2 Still to confirm before step 3

- The exact open datasets per locale (listed in `SOURCES.md` as they are chosen; D6 allows fetching them).
- Whether the e2e factories live in the API (`apps/api/e2e/factories`) or in a shared test package used by the
  browser suites too — decided during the audit (step 2).
