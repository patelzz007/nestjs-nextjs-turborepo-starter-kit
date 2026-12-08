// The lint-canary helpers themselves: what they report for a snippet, and how they read oxlint's report.
import { afterEach, describe, expect, it, vi } from "vitest";

import { TURBO_PLUGIN } from "../oxlint/js-plugins.js";
import { isolatedConfig, lintAsIf, oxlintEnvironment, PARSE_ERROR_RULE_ID, ruleIdsFor, ruleMessagesFor } from "../oxlint/testing.js";

const DEBUGGER_OFF = isolatedConfig({ rules: { "no-debugger": "error" } });
const TURBO_ENV_RULE = isolatedConfig({ jsPlugins: [TURBO_PLUGIN], rules: { "turbo/no-undeclared-env-vars": "error", "no-debugger": "error" } });

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("oxlintEnvironment", () => {
	it("keeps only what a Node process needs to start, dropping debug, preload and coverage switches", () => {
		expect(
			oxlintEnvironment({
				PATH: "/usr/bin",
				HOME: "/home/ci",
				TMPDIR: "/tmp",
				RUNNER_DEBUG: "1",
				DEBUG: "*",
				NODE_OPTIONS: "--require ./hook.js",
				NODE_V8_COVERAGE: "/tmp/coverage",
				FORCE_COLOR: "3",
			}),
		).toEqual({ PATH: "/usr/bin", HOME: "/home/ci", TMPDIR: "/tmp" });
	});

	it("leaves out a variable the parent does not have", () => {
		expect(oxlintEnvironment({})).toEqual({});
	});
});

describe("ruleIdsFor", () => {
	it("names the rules that fired for one snippet, and none for a clean one", () => {
		expect(ruleIdsFor(DEBUGGER_OFF, "debugger;\n", "src/a.js")).toEqual(["no-debugger"]);
		expect(ruleIdsFor(DEBUGGER_OFF, "export const a = 1;\n", "src/a.js")).toEqual([]);
	});
});

describe("lintAsIf", () => {
	it("reports a snippet oxlint cannot parse as a parse error, instead of failing to read the report", () => {
		const reports = lintAsIf(DEBUGGER_OFF, { "src/broken.js": "const = ;\n" })["src/broken.js"] ?? [];

		expect(reports.map((report) => report.ruleId)).toContain(PARSE_ERROR_RULE_ID);
	});

	// CI run 48000626140, attempt 2 ("re-run with debug logging"): with RUNNER_DEBUG set, eslint-plugin-turbo printed
	// its debug lines onto oxlint's stdout ahead of the JSON report, and every canary failed to read the report.
	it("reads the report when the parent runs with GitHub's debug logging on", () => {
		vi.stubEnv("RUNNER_DEBUG", "1");

		expect(ruleIdsFor(TURBO_ENV_RULE, "debugger;\nexport const a = process.env.UNDECLARED_CANARY;\n", "src/a.js")).toContain("no-debugger");
	});

	it("fails loudly when oxlint itself cannot run (not a lint result)", () => {
		expect(() => lintAsIf({ ...DEBUGGER_OFF, rules: { "no-such-plugin/no-such-rule": "error" } }, { "src/a.js": "export const a = 1;\n" })).toThrow();
	});
});

describe("ruleMessagesFor", () => {
	it("gives the one rule's messages, and none for a clean snippet", () => {
		expect(ruleMessagesFor(DEBUGGER_OFF, "debugger;\n", "src/a.js", "no-debugger")).toHaveLength(1);
		expect(ruleMessagesFor(DEBUGGER_OFF, "export const a = 1;\n", "src/a.js", "no-debugger")).toEqual([]);
	});
});
