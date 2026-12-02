import { defineConfig } from "vitest/config";

// Vitest's defaults otherwise (tests in `__tests__/`, found by name).
export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not.
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**"],
			// 2026-11-23: 98.9% lines, 98.7% statements, 95.7% functions, 95.5% branches.
			thresholds: { lines: 98, statements: 98, functions: 95, branches: 95 },
		},
	},
});
