import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, the CDK app's entry point included.
			include: ["lib/**/*.ts", "bin/**/*.ts"],
			thresholds: { lines: 97, statements: 97, functions: 95, branches: 95 },
		},
		environment: "node",
		// Tests live in a `__tests__/` folder (rules/11 → "Where tests live").
		include: ["__tests__/**/*.test.ts"],
	},
});
