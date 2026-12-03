import { describe, expect, it } from "vitest";

import {
	isCacheHit,
	isPackageFinished,
	parseCoverageLine,
	parseFailedTasks,
	parseFailedTest,
	parseJestTestTotal,
	parsePackageCount,
	parsePackagesInScope,
	parseStage,
	parseTaskLine,
	parseTestFile,
} from "../task-output.ts";

describe("parseCoverageLine", () => {
	it("reads each metric of a text-summary block, Vitest's and Jest's alike", () => {
		expect(parseCoverageLine("Statements   : 100% ( 22867/22867 )")).toStrictEqual({ metric: "statements", count: { covered: 22_867, total: 22_867 } });
		expect(parseCoverageLine("Branches     : 99.5% ( 1990/2000 )")).toStrictEqual({ metric: "branches", count: { covered: 1990, total: 2000 } });
		expect(parseCoverageLine("Functions    : Unknown% ( 0/0 )")).toStrictEqual({ metric: "functions", count: { covered: 0, total: 0 } });
		expect(parseCoverageLine("Lines        : 100% ( 21805/21805 )")?.metric).toBe("lines");
	});

	it("ignores any other line, a coverage table's file rows included", () => {
		expect(parseCoverageLine("=============================== Coverage summary ===============================")).toBeUndefined();
		expect(parseCoverageLine("All files    |     100 |      100 |     100 |     100 |")).toBeUndefined();
		expect(parseCoverageLine("Methods      : 100% ( 1/1 )")).toBeUndefined();
	});
});

describe("parseTaskLine", () => {
	it("splits a turbo line into its workspace, task and text", () => {
		expect(parseTaskLine("@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms")).toStrictEqual({
			workspace: "@workspace/api",
			task: "test",
			text: " ✓ src/a.spec.ts (4 tests) 11ms",
		});
	});

	it("reads through colour codes, and leaves other lines alone", () => {
		expect(parseTaskLine("\u001B[32m@workspace/ui:lint: ok\u001B[39m")?.workspace).toBe("@workspace/ui");
		expect(parseTaskLine("   • turbo 2.11.10")).toBeUndefined();
	});
});

describe("parsePackageCount", () => {
	it("reads turbo's plan", () => {
		expect(parsePackageCount("   • Running test in 21 packages")).toBe(21);
		expect(parsePackageCount("   • Running lint in 1 package")).toBe(1);
		expect(parsePackageCount("   • Remote caching disabled")).toBeUndefined();
	});
});

describe("parseTestFile", () => {
	it("reads Vitest's file lines", () => {
		expect(parseTestFile(" ✓ src/a.test.tsx (10 tests) 148ms")).toStrictEqual({ file: "src/a.test.tsx", passed: true, tests: 10, durationMs: 148 });
		expect(parseTestFile(" ✓ src/b.test.ts (1 test) 2ms")?.tests).toBe(1);
		expect(parseTestFile(" ❯ src/c.test.ts (7 tests | 1 failed) 10ms")).toStrictEqual({ file: "src/c.test.ts", passed: false, tests: 7, durationMs: 10 });
	});

	it("reads a file line that names its Vitest project first, as the API's `isolated` and `shared` projects print them", () => {
		// Regression: these lines went uncounted, so the push dashboard left out all of the API's 838 test files.
		expect(parseTestFile(" ✓  isolated  src/contexts/identity/__tests__/bootstrap.cli.spec.ts (2 tests) 693ms")).toStrictEqual({
			file: "src/contexts/identity/__tests__/bootstrap.cli.spec.ts",
			passed: true,
			tests: 2,
			durationMs: 693,
		});
		expect(parseTestFile(" ❯  shared  src/a.spec.ts (3 tests | 1 failed) 1.5s")).toStrictEqual({ file: "src/a.spec.ts", passed: false, tests: 3, durationMs: 1500 });
		// A file at the root still reads as the file, not as a project.
		expect(parseTestFile(" ✓ a.spec.ts (4 tests) 1ms")?.file).toBe("a.spec.ts");
	});

	it("reads Jest's file lines, which carry no count", () => {
		expect(parseTestFile("PASS src/a.test.tsx (5.2 s)")).toStrictEqual({ file: "src/a.test.tsx", passed: true, tests: undefined, durationMs: 5200 });
		expect(parseTestFile("FAIL src/b.test.tsx")?.passed).toBe(false);
	});

	// Regression (2026-12-03): expo-boilerplate's Jest has `projects` (`app`, `scripts`), whose `displayName` comes
	// before the path; every file showed as "app".
	it("reads past a Jest project's display name, and never takes the time for the path", () => {
		expect(parseTestFile("PASS app src/a.test.tsx (5.2 s)")).toStrictEqual({ file: "src/a.test.tsx", passed: true, tests: undefined, durationMs: 5200 });
		expect(parseTestFile("FAIL scripts scripts/lib/b.test.ts")).toStrictEqual({ file: "scripts/lib/b.test.ts", passed: false, tests: undefined, durationMs: undefined });
		expect(parseTestFile("PASS a.test.tsx (3.1 s)")?.file).toBe("a.test.tsx");
	});

	it("ignores a single test's line and everything else", () => {
		expect(parseTestFile("      × the light variant meets every minimum 4ms")).toBeUndefined();
		expect(parseTestFile(" Test Files  22 passed (22)")).toBeUndefined();
	});
});

describe("parseJestTestTotal", () => {
	it("reads Jest's closing count, not Vitest's", () => {
		expect(parseJestTestTotal("Tests:       1737 passed, 1737 total")).toBe(1737);
		expect(parseJestTestTotal("Tests:       2 failed, 1 skipped, 10 passed, 13 total")).toBe(10);
		expect(parseJestTestTotal("      Tests  225 passed (225)")).toBeUndefined();
	});
});

describe("parseFailedTasks", () => {
	it("lists the tasks turbo names", () => {
		expect(parseFailedTasks("  Failed:    @workspace/ui#test, @workspace/api#test")).toStrictEqual(["@workspace/ui#test", "@workspace/api#test"]);
		expect(parseFailedTasks("  Tasks:    3 successful")).toStrictEqual([]);
	});
});

describe("parseTestFile durations", () => {
	it("reads seconds, a skipped count, and no time at all", () => {
		expect(parseTestFile(" ✓ src/a.test.ts (3 tests | 1 skipped) 1.5s")?.durationMs).toBe(1500);
		expect(parseTestFile(" ✓ src/a.test.ts (3 tests)")?.durationMs).toBeUndefined();
		expect(parseTestFile("PASS src/b.test.tsx")?.durationMs).toBeUndefined();
	});
});

describe("parsePackagesInScope", () => {
	it("lists turbo's packages, and ignores any other line", () => {
		expect(parsePackagesInScope("   • Packages in scope: @workspace/api, @workspace/ui")).toStrictEqual(["@workspace/api", "@workspace/ui"]);
		expect(parsePackagesInScope("   • Remote caching disabled")).toBeUndefined();
	});
});

describe("parseFailedTest", () => {
	it("names a test from Vitest and from Jest", () => {
		expect(parseFailedTest(" FAIL  src/a.test.ts > login > rejects a bad password")).toBe("src/a.test.ts > login > rejects a bad password");
		expect(parseFailedTest("  ● login › rejects a bad password")).toBe("login › rejects a bad password");
	});

	it("names a failed test under a Vitest project without the project, and keeps a root file whole", () => {
		expect(parseFailedTest(" FAIL   isolated  src/a.spec.ts > login > rejects")).toBe("src/a.spec.ts > login > rejects");
		expect(parseFailedTest(" FAIL  a.spec.ts > login > rejects")).toBe("a.spec.ts > login > rejects");
	});

	it("isn't fooled by Jest's console heading or a file result", () => {
		expect(parseFailedTest("  ● Console")).toBeUndefined();
		expect(parseFailedTest("FAIL src/a.test.tsx (5.2 s)")).toBeUndefined();
	});
});

describe("isCacheHit", () => {
	it("knows turbo's replay line", () => {
		expect(isCacheHit("cache hit, replaying logs 698b97512f6f095d")).toBe(true);
		expect(isCacheHit("cache bypass, force executing 40222f574f5da2dd")).toBe(false);
	});
});

describe("isPackageFinished", () => {
	it("knows both runners' closing totals", () => {
		expect(isPackageFinished("  Test Files  10 passed (10)")).toBe(true);
		expect(isPackageFinished("Tests:       3 passed, 3 total")).toBe(true);
		expect(isPackageFinished(" ✓ src/a.test.ts (3 tests) 5ms")).toBe(false);
	});
});

describe("parseStage", () => {
	it("reads lint-staged's marks", () => {
		expect(parseStage("⋯ Preparing lint-staged…")).toStrictEqual({ text: "Preparing lint-staged…", status: "running" });
		expect(parseStage("✔ Done preparing lint-staged!")).toStrictEqual({ text: "Done preparing lint-staged!", status: "passed" });
		expect(parseStage("✖ oxlint failed")).toStrictEqual({ text: "oxlint failed", status: "failed" });
		expect(parseStage("↓ Skipped")).toStrictEqual({ text: "Skipped", status: "skipped" });
	});

	it("shortens a staged-lint command to its tool and folder", () => {
		expect(parseStage('✔ node packages/tooling/src/run-in-workspace/cli.ts "apps/web" oxlint --no-error-on-unmatched-pattern "src/a.ts"')?.text).toBe("oxlint in apps/web");
	});

	it("ignores any other line", () => {
		expect(parseStage("    *.ts — 1 file")).toBeUndefined();
	});
});
