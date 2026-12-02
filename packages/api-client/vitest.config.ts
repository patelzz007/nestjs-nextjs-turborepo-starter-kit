import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	test: {
		// Coverage floors (enhancement 3.1): measured on 2026-11-03, set just below. Raise them as tests are
		// added; never lower them. `pnpm test` measures (`--coverage`); a single-file `vitest run` doesn't.
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not; test support (src/testing) is not source.
			include: ["src/**/*.{ts,tsx}"],
			exclude: ["**/__tests__/**", "src/testing/**"],
			// 2026-11-23: 98.6% lines, 98.7% statements, 98.8% functions, 95.2% branches.
			thresholds: { lines: 98, statements: 98, functions: 98, branches: 95 },
		},
		environment: "node",
		// Tests live in `__tests__/` folders beside the code they test (rules/11 → "Where tests live").
		include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
	},
	// No resolve aliases: `@workspace/shared` resolves through its package.json
	// `exports`, whose `development` condition (Vite's default outside
	// production) points at src/ — the same path TypeScript and Next use.
});
