import { defineConfig } from "vitest/config";

// Vitest's defaults otherwise (tests in `__tests__/`, found by name).
export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not. The kit's rules and plugin are measured in @kit/config.
			include: ["*.js", "rules/**/*.js"],
			exclude: ["__tests__/**"],
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
	},
});
