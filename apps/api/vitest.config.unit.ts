import { isolatedAndSharedProjects, workspacePackageAliases } from "@workspace/tooling/vitest-isolation";
import { defineConfig } from "vitest/config";

// Every unit spec under src/, prisma/, scripts/ and e2e/support/ (all type-checked by tsconfig.json, the API's full
// program) runs: a new spec is picked up by its filename, never by editing a list. End-to-end specs are
// `*.e2e-spec.ts` (a different suffix, run by vitest.config.e2e.ts) and do not match. They run in two projects:
// the specs that replace modules or touch global state keep a module registry of their own; the rest share one per
// worker (packages/tooling/src/vitest-isolation says why and which).
const UNIT_SPECS: readonly string[] = ["src/**/*.spec.ts", "prisma/**/*.spec.ts", "scripts/**/*.spec.ts", "e2e/support/**/*.spec.ts"];

export default defineConfig({
	// Nest's decorators are TypeScript's legacy ("experimental") ones, and its injector reads the constructor types
	// they emit (`design:paramtypes`), as tsconfig.build.json compiles them. Vite 8 transforms with oxc (its `esbuild`
	// option is ignored once `oxc` applies), so the setting lives here.
	oxc: {
		decorator: {
			legacy: true,
			emitDecoratorMetadata: true,
		},
	},
	test: {
		// Coverage floors (enhancement 3.1): every source file under src/ counts, a file no test loads included.
		// Every layer of every context and of platform (domain, application, presentation and infrastructure) is held
		// at 100% on all four metrics (Rounds 21 and 22, 2026-12-02); a change that leaves a line, branch or function
		// untested fails `pnpm test`. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**", "**/*.spec.ts"],
			thresholds: {
				lines: 100,
				statements: 100,
				functions: 100,
				branches: 100,
			},
		},
		environment: "node",
		// Existing src/**/*.spec.ts files use bare describe/it/expect globals.
		globals: true,
		// setup-unit-env.ts installs the hermetic TEST-ONLY env fixture BEFORE
		// test-file imports evaluate (module files read getApiConfig() at load).
		setupFiles: ["./e2e/setup-unit-env.ts"],
		// Email/notification specs never touch the network or a real DB — all
		// external calls (Resend, Prisma) are mocked.
		testTimeout: 15_000,
		hookTimeout: 15_000,
		// Exposes `globalThis.gc` so a spec can force a real major GC when that is
		// what it tests (post-gc-heap-probe.spec.ts), instead of waiting for V8 to
		// choose one — which made the outcome depend on machine load.
		execArgv: ["--expose-gc"],
		projects: isolatedAndSharedProjects(import.meta.dirname, UNIT_SPECS, workspacePackageAliases(`${import.meta.dirname}/../..`)),
	},
});
