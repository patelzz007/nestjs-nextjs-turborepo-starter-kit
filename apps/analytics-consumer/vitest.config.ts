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
			// 2026-11-23: 99.6% lines, 99.6% statements, 100% functions, 97.4% branches.
			thresholds: { lines: 99, statements: 99, functions: 99, branches: 97 },
		},
		environment: "node",
		// Unit tests: the inbox store is an in-memory port — no Kafka, no Postgres.
		include: ["src/**/*.spec.ts"],
		exclude: ["src/**/*.e2e-spec.ts"],
	},
});
