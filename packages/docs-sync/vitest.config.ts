import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			include: ["src/**/*.ts"],
			// The CLIs only wire the environment to the tested modules.
			// Test helpers in `__tests__/` are not product code.
			exclude: ["src/cli.ts", "src/sources/notion/import/cli.ts", "src/**/__tests__/**"],
			thresholds: { lines: 98, statements: 98, functions: 98, branches: 95 },
		},
		environment: "node",
		// Tests live in `__tests__/` folders beside the code they test (rules/11 → "Where tests live").
		include: ["src/**/__tests__/**/*.test.ts"],
	},
});
