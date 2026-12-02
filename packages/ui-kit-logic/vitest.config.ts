import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-16 when these modules moved here from
		// @workspace/shared, set just below. Raise them as tests are added; never lower them. `pnpm test`
		// measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, tested or not; tests in `__tests__/` are not source.
			include: ["src/**/*.ts"],
			exclude: ["src/**/__tests__/**"],
			thresholds: { lines: 98, statements: 98, functions: 97, branches: 95 },
		},
		environment: "node",
		// Tests live in `__tests__/` folders beside the code they test (rules/11 → "Where tests live").
		include: ["src/**/__tests__/**/*.test.ts"],
	},
});
