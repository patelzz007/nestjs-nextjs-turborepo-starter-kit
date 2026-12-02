import { defineConfig } from "vitest/config";

// Vitest's defaults otherwise (tests in `__tests__/`, found by name).
export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not. The Postgres inbox store's statements and transactions
			// are unit-tested against a recording pool; its SQL is proven against a real database by
			// apps/analytics-consumer's e2e suite.
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**"],
			// 2026-11-23: 99.6% lines, 99.6% statements, 100% functions, 97.5% branches.
			thresholds: { lines: 99, statements: 99, functions: 99, branches: 97 },
		},
	},
});
