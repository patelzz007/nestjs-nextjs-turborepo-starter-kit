// jest-expo for the React Native UI kit — the same runner, preset and
// resolution rules as apps/mobile (ADR 031): React Native's transforms and
// native-module mocks are built for Jest, not Vitest.

const { availableParallelism } = require("node:os");

const { transformIgnorePatterns: EXPO_TRANSFORM_IGNORE_PATTERNS } = require("jest-expo/jest-preset");

/**
 * Jest's own default worker count: every core but one. Set explicitly because jest-expo's preset sets `maxWorkers: 1`
 * whenever `TURBO_HASH` is set, assuming Turborepo runs several workspaces' tests at once. This repo runs them one at
 * a time (`turbo run test --concurrency=1`, docs/technical/operations/ci.md), so under `pnpm test` that cap ran this
 * suite in one process (as in apps/mobile/jest.config.js).
 */
const MAX_WORKERS = Math.max(availableParallelism() - 1, 1);

/**
 * Packages published as ES modules only (as in apps/mobile/jest.config.js). Metro bundles them as they are;
 * Jest runs CommonJS, so Babel compiles them like React Native's own packages: FormatJS, which formats the
 * translation catalogues' ICU messages (`formatMessage` in @workspace/shared), and TanStack Table, the `DataTable`
 * engine (with its core and store).
 */
const ES_MODULE_ONLY_PACKAGES = ["intl-messageformat", "@formatjs", "@tanstack/react-table", "@tanstack/table-core", "@tanstack/react-store", "@tanstack/store", "pele"];

/** jest-expo's first pattern: skip node_modules except an allow-list, `(?!(a|b|…))`. */
const ALLOW_LIST_START = "/node_modules/(?!(";

function withEsModuleOnlyPackages(patterns) {
	const [allowList, ...rest] = patterns;
	if (allowList === undefined || !allowList.startsWith(ALLOW_LIST_START)) {
		throw new Error(`jest-expo's transformIgnorePatterns changed shape (${String(allowList)}): update jest.config.js`);
	}
	return [`${ALLOW_LIST_START}${ES_MODULE_ONLY_PACKAGES.join("|")}|${allowList.slice(ALLOW_LIST_START.length)}`, ...rest];
}

/** @type {import("jest").Config} */
module.exports = {
	// Coverage floors (enhancement 3.1, plan C-01): every metric reached 100% on 2026-12-06 and the floor followed it.
	// Never lower them. `pnpm test` measures (`jest --coverage`).
	coverageReporters: ["text-summary"],
	// Every source file counts, loaded by a test or not; tests in `__tests__/` are not source.
	collectCoverageFrom: ["src/**/*.{ts,tsx}", "!src/**/__tests__/**", "!src/**/*.d.ts"],
	coverageThreshold: { global: { lines: 100, statements: 100, functions: 100, branches: 100 } },
	preset: "jest-expo",
	maxWorkers: MAX_WORKERS,
	resolver: "<rootDir>/jest.resolver.cjs",
	transformIgnorePatterns: withEsModuleOnlyPackages(EXPO_TRANSFORM_IGNORE_PATTERNS),
	setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
	moduleNameMapper: {
		// Uniwind compiles CSS in Metro; tests render without styles.
		"\\.css$": "<rootDir>/test/style-mock.cjs",
	},
	// Tests live in `__tests__/` folders beside the code they test (rules/11 → "Where tests live").
	// The test helpers in `test/` are tested beside them too.
	testMatch: ["<rootDir>/src/**/__tests__/**/*.test.{ts,tsx}", "<rootDir>/test/__tests__/**/*.test.{ts,tsx}"],
	clearMocks: true,
	restoreMocks: true,
};
