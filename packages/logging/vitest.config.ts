import { defineConfig } from "vitest/config";

// Tests live in `__tests__/` beside the code (R11). Every source file counts, loaded by a test or not.
export default defineConfig({
	test: {
		// The post-GC heap probe's spec forces the exact collection it tests (a major GC) instead of waiting for V8 to
		// choose one, which made the outcome depend on machine load.
		execArgv: ["--expose-gc"],
		coverage: {
			provider: "v8",
			reporter: ["text-summary"],
			include: ["src/**/*.ts"],
			exclude: ["**/__tests__/**"],
			thresholds: { lines: 100, statements: 100, functions: 100, branches: 100 },
		},
	},
});
