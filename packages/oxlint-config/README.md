# `@workspace/oxlint-config`

This repository's Oxlint configuration: the kit's shared rules ([`@kit/config`](../config/README.md)) plus everything that names this repository's own layout.

- **Entry points** (see `package.json#exports`, each with a `.d.ts`): `base`, `react-internal`, `next-js`, `react-native`, `nestjs`, `import-boundaries`.
- **Built on `@kit/config`.** The type-safety and naming rules, the `workspace` JS plugin, `composeConfigs` and the lint test helpers (`@kit/config/oxlint/testing`) live there; this package adds the import boundaries (which name this repository's apps, packages and DDD contexts) and the React, Next.js and React Native presets.
- **Compose, never extend.** A workspace's `oxlint.config.ts` is `composeConfigs(sharedConfig, { …its own blocks })`, with `composeConfigs` from `@kit/config/oxlint/compose`. Oxlint's `extends` drops `env`, `globals`, `settings` and `ignorePatterns`.
- **The rule set** is the explicit lists in `rules/*.js` here (React, Next.js, React Native, accessibility) and in `@kit/config` (JavaScript, TypeScript, NestJS); every category is off, every rule an `error`. `import-boundaries.js` holds the import and global boundaries. `js-plugins.js` says where the React, Next.js and React Native ESLint-API plugins are loaded from.
- **Tests** in `__tests__/`: the presets, the import boundaries, the client-only widget allowlist, the React version and the declarations.

Full documentation: [`docs/technical/tooling/oxlint.md`](../../docs/technical/tooling/oxlint.md), including section 3.1 "Import boundaries"; the decision: [ADR 063](../../docs/adr/063-oxlint-oxfmt-typescript-7-and-tsrs.md).
