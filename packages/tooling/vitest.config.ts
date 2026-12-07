import { defineConfig } from "vitest/config";

// Vitest's defaults otherwise (tests in `__tests__/`, found by name).
export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, tested or not; test helpers in `__tests__/` are not product code.
			include: ["src/**/*.ts"],
			exclude: ["src/**/__tests__/**", "src/testing/**"],
			// 2026-12-06 (plan C-01): 100% on every metric, and the floor follows. Never lower it.
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
	},
});
