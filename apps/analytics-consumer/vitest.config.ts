import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not; tests and test-only support (src/testing) are not source.
			// The login provisioning's decisions are unit-tested against a fake connection; its SQL is proven by the e2e
			// suite against a real database.
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**", "src/testing/**"],
			// 2026-12-06 (plan C-01): 100% on every metric, and the floor follows. Never lower it.
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
		environment: "node",
		// Unit tests: the inbox store is an in-memory port — no Kafka, no Postgres.
		include: ["src/**/*.spec.ts"],
		exclude: ["src/**/*.e2e-spec.ts"],
	},
});
