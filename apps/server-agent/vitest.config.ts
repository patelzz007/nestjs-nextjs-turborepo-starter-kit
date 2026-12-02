import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not; test files and their helpers are not source.
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**"],
			thresholds: { lines: 99, statements: 99, functions: 98, branches: 96 },
		},
		environment: "node",
		// Unit tests only: the machine readings and the API are ports, faked in the tests.
		include: ["src/**/*.spec.ts"],
	},
});
