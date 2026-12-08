---
title: Tooling reference
description: Every tool in packages/tooling, who runs it, the settings it reads, and the config files that keep their own format.
order: 360
author: Platform Team
category: Tooling
date: 1793923200000
lastUpdated: 1793923200000
editedAt: 1795628940000
coverImage: /images/covers/technical/tooling/tools.webp
tags:
  - tooling
---

Every tool lives in `packages/tooling/src/<tool>/` as an engine, a `cli.ts` and `__tests__/`, and runs on Node directly.\
Tools that only fit this starter's architecture are in `src/starter/`. This repository's own values are in the root\
`tooling.config.ts`. A test fails when a tool exists that this page doesn't list.

## Tools

| Entry point (in `packages/tooling/src/`) | What it does | Who runs it | Settings it reads |
| --- | --- | --- | --- |
| `api-ci-env/cli.ts` | Writes the API env file CI and `ci:local` use. | GitHub CI, `ci:local` | `ports` |
| `app-secrets/cli.ts` | Generates app secrets, or adds them to an env file. | You | — |
| `bundle-budget/cli.ts` | Checks bundle sizes against `budgets/bundle.json`. | GitHub CI, you | `budgets`, `nextApps` |
| `ci-changes/cli.ts` | Decides whether a pull request touches anything but documentation. | GitHub CI | — |
| `ci-diagnostics/cli.ts` | Records a failed or cancelled CI job's memory, processes, disks and kernel log, and names any kernel out-of-memory kill (`.github/actions/ci-diagnostics`). | GitHub CI | — |
| `ci-local/cli.ts` | Runs CI's jobs on this machine. | You | `folders`, `workspaces`, `ports`, `artifacts` |
| `dependency-exceptions/cli.ts` | Checks dated dependency exceptions. | GitHub CI | — |
| `docs-guard/cli.ts` | Keeps hand edits out of generated docs, and decides whether a docs sync may merge by itself. | GitHub CI | — |
| `deploy/docs-gate-cli.ts` | Receives, checks and activates a docs release on the server. | Deploy | `folders`, `ports` |
| `deploy/gate-cli.ts` | Gates a deploy on the previous release. | Deploy | `deploy` |
| `deploy/release-cli.ts` | Activates a release on the server. | Deploy | `deploy` |
| `dev-timing/cli.ts` | Measures how fast `pnpm dev` comes up. | You | `ports`, `workspaces`, `artifacts` |
| `env-example-secrets/cli.ts` | Fails when a `.env.example` holds a real secret. | GitHub CI, `ci:local` | `envExampleFiles` |
| `kit-compare/cli.ts` | Lists every web-kit file that differs from its copy in `nextjs-admin-dashboard-layout`, and with `--sync` copies this repository's version across ([Kit compare](kit-compare.md)). | You (`pnpm kit:compare`) | `kitPairs` |
| `load-baseline/cli.ts` | Runs the load test and checks it against `budgets/load.json`. | Nightly CI | `budgets`, `ports` |
| `migration-history/cli.ts` | Fails when committed migration history changes. | GitHub CI, `ci:local` | `migrations` |
| `playwright-in-docker/cli.ts` | Runs a Playwright suite in Playwright's Linux image. | You, `ci:local`, GitHub CI | — |
| `playwright-in-docker/docker-forward-and-run.ts` | Forwards ports inside that container. | Inside the container | — |
| `pre-commit/cli.ts` | The git pre-commit check, with the live dashboard. | Git hook | — |
| `pre-push/cli.ts` | The git pre-push check, with the live dashboard. | Git hook | — |
| `project-identity/cli.ts` | Applies or checks `project.json` everywhere. | You | `folders` |
| `retry/cli.ts` | Runs an install (`pnpm install`, `go install`, `playwright install`) up to three times; never a test. | GitHub CI | — |
| `rewrite-imports/cli.ts` | Rewrites module specifiers (imports, `require`, `vi.mock`, package.json dependency names, tsconfig `extends`) from one name to another when code moves into a package; nothing else in a file changes (`--map <from>=<to> <folder or file>…`). `--move <old path>=<package>` resolves each relative import against its file and renames the ones that reached the moved path, at any depth, then merges the `import { … }` lines it made duplicate. | You (`pnpm tools rewrite-imports`) | — |
| `scaffold-package/cli.ts` | Creates a public kit package in the public packages folder: `package.json` (MIT, `"private": true`, `development` exports, an optional `./contracts` entry), README in the `rules/14` shape, tsconfig and oxlint config from `@kit/config` only, vitest at 100% coverage, a first test (`<name> [--nestjs] [--contracts]`). Refuses an existing folder. | You (`pnpm tools scaffold-package`) | `publicPackages` |
| `run-in-workspace/cli.ts` | Runs a command inside a workspace (lint-staged). | Git hook (lint-staged) | — |
| `starter/certification-check/cli.ts` | Checks a sample field went through every layer. | You | — |
| `starter/mobile-cold-start/cli.ts` | Measures the Android cold start. | Nightly CI | — |
| `starter/mobile-device-tests/cli.ts` | Runs the Maestro flows on a device. | Nightly CI, you | — |
| `starter/mobile-route-types/cli.ts` | Writes the mobile app's route types, or checks them with `--check`. | You | `folders` |
| `starter/mobile-readme-screenshots/cli.ts` | Retakes the README's phone screenshots. | You | — |
| `starter/scaffold-context/cli.ts` | Creates a new bounded context. | You | — |
| `tools/cli.ts` | The `pnpm tools` menu. | You | `tools` |
| `wait-for-http/cli.ts` | Waits until URLs answer. | GitHub CI, `ci:local` | — |

`pnpm tools` lists the occasional commands; their names and commands are `tools` in `tooling.config.ts`.

## Not converted yet

`apps/docs/scripts/capture-api-samples.mjs` is still JavaScript: 1,500 lines of untyped API responses need real schemas.

## Config files that keep their own format

| File | What it is for |
| --- | --- |
| `postcss.config.mjs` (×4) | Tailwind's build step in each web app and the docs site |
| `rspack.config.mjs` | The API's bundler |
| `jest.resolver.cjs` (×2) | Jest's module resolution for the mobile app and `packages/ui-native` |
| The Babel config | Expo's transform for the mobile app |
| `lint-staged.config.mjs` | Which checks run on staged files |
