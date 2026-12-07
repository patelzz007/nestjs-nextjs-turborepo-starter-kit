# `@kit/config`

The TypeScript and oxlint configuration every kit package builds and lints with. It is the only dev-tooling
dependency a public package may have (packages plan R14), so the packages can leave this repository at any moment
without rewriting their config.

| | |
|---|---|
| **What it is** | Strict compiler options, the kit's type-safety and naming lint rules, the kit's own oxlint plugin (`workspace/*` rules) and the public package import boundary |
| **Runtime** | Build and lint time only (Node). Never loaded by a running application |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | None: any repository may use it. It imports nothing from `@workspace/*` or `apps/*` |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/config/tsconfig/base.json` | Strict compiler options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, bundler resolution) |
| `@kit/config/tsconfig/nestjs.json` | The base plus decorators and decorator metadata |
| `@kit/config/oxlint/base` | `config`, the base rules; `SOURCE_FILES`, `TYPESCRIPT_FILES`, `JAVASCRIPT_FILES`, `NAMING_CONVENTION` |
| `@kit/config/oxlint/nestjs` | `nestjsConfig` (base + the NestJS rules) and `NESTJS_NAMING_CONVENTION` |
| `@kit/config/oxlint/package` | `publicPackageImportBoundaryConfig`: no `@workspace/*`, no relative climb into `apps/` or `packages/` (R1, R2) |
| `@kit/config/oxlint/compose` | `composeConfigs(...configs)`: merges configs explicitly (oxlint's `extends` drops `env`, `globals`, `settings` and `ignorePatterns`) |
| `@kit/config/oxlint/restricted-syntax-rules` | `restrictedSyntaxRules`: casts, `unknown` / `never`, runtime `typeof`, `[0]`, tenancy naming |
| `@kit/config/oxlint/plugin` | The `workspace` oxlint JS plugin: `restricted-imports`, `restricted-syntax`, `naming-convention`, `ssr-false-allowlist`, `no-server-import-in-client-component` |
| `@kit/config/oxlint/testing` | `lintAsIf`, `ruleIdsFor`, `ruleMessagesFor`, `isolatedConfig`: lint snippets with the real `oxlint` binary in a temp folder |
| `@kit/config/oxlint/types` | The option shapes (types only) |

## Options and required models

None. A package's `oxlint.config.ts` is:

```ts
import { config as baseConfig } from "@kit/config/oxlint/base";
import { composeConfigs } from "@kit/config/oxlint/compose";
import { publicPackageImportBoundaryConfig } from "@kit/config/oxlint/package";

export default composeConfigs(baseConfig, { overrides: [publicPackageImportBoundaryConfig] });
```

`pnpm tools scaffold-package <name>` writes it, with the tsconfig and vitest config, for a new package.

## Tests

`__tests__/`: a `RuleTester` suite per kit rule, the compose rules, the presets, the public package boundary and
the declarations (every entry point's `.d.ts` matches its runtime exports). Coverage: 100% on all four metrics.

In this repository, `@workspace/oxlint-config` and `@workspace/typescript-config` build on this package and add
what names this repository's own layout (its apps, its contexts, its frontend presets). Full documentation:
[`docs/technical/tooling/oxlint.md`](../../docs/technical/tooling/oxlint.md).
