// ============================================
// scripts/lib/tsx-workspace-source.ts — run a script against the workspace packages' SOURCE
// ============================================
// Every `@kit/*` / `@workspace/*` package exports a `development` condition pointing at its `src/` (and a default one
// pointing at a built `dist/`). Node and `tsx` only use the default unless told otherwise, so a script launched
// without this flag loads whatever `dist/` was last built — stale as soon as a package's source changes (a missing
// export, or old behaviour). The API's rspack bundle and the workers' `tsx watch` already pass the condition; every
// in-repo `tsx` launch (package scripts, Prisma's seed hook, specs that spawn a script) passes it too.
//
// Loading that source also needs the right compiler flags: tsx applies a tsconfig only to the files its `include`
// covers, so `--tsconfig=tsconfig.tsx.json` (tsconfig.json plus the packages' `src/`) gives the kits' Nest decorators
// `experimentalDecorators`. Without it a kit's parameter decorator fails to load (the minimal-seed e2e found this).
// The package.json scripts and prisma.config.ts pass the same two flags.
//
// Design: one named constant (single source) instead of the flags repeated at each spawn.

/** The `tsx` arguments that make workspace packages resolve to their source, compiled with the API's flags. Put them before the script path. */
export const TSX_WORKSPACE_SOURCE_ARGS: readonly string[] = ["--tsconfig=tsconfig.tsx.json", "--conditions=development"];
