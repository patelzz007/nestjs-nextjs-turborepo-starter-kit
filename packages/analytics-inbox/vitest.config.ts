import { defineConfig } from "vitest/config";

// Tests in `__tests__/`, found by name. Every source file counts, loaded by a test or not. The Postgres inbox store's
// statements and transactions are unit-tested against a recording pool; its SQL is proven against a real database by
// apps/analytics-consumer's e2e suite.
export default defineConfig({
	test: {
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**"],
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
	},
});
