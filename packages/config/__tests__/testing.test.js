// The lint-canary helpers themselves: what they report for a snippet, and how they read oxlint's report.
import { describe, expect, it } from "vitest";

import { isolatedConfig, lintAsIf, PARSE_ERROR_RULE_ID, ruleIdsFor, ruleMessagesFor } from "../oxlint/testing.js";

const DEBUGGER_OFF = isolatedConfig({ rules: { "no-debugger": "error" } });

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
