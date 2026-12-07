import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			include: ["src/**/*.ts"],
			// Every source file counts, the CLI entries too (their tests run them with the command mocked). Test helpers
			// in `__tests__/` are not product code.
			exclude: ["src/**/__tests__/**"],
			// 2026-12-06 (plan C-01): 100% on every metric, and the floor follows. Never lower it.
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
		environment: "node",
		// Tests live in `__tests__/` folders beside the code they test (rules/11 → "Where tests live").
		include: ["src/**/__tests__/**/*.test.ts"],
	},
});
