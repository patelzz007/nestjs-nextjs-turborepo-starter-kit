import { defineConfig } from "vitest/config";

// Vitest's defaults otherwise (tests in `__tests__/`, found by name).
export default defineConfig({
	test: {
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			// Every source file counts, loaded by a test or not. The plugin rules run in-process through oxlint's own
			// RuleTester (`*.rule.test.js`), so their branches are measured; the binary-driven canaries prove the wiring.
			include: ["oxlint/**/*.js"],
			exclude: ["__tests__/**"],
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
	},
});
