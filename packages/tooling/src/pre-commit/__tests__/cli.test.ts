import type { SpawnSyncReturns } from "node:child_process";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";
import { settings } from "../../shared/settings.ts";
import type { RunChecksOptions } from "../../terminal-progress/run-checks.ts";

const checks = vi.hoisted((): { runs: RunChecksOptions[]; passed: boolean } => ({ runs: [], passed: true }));
vi.mock("../../terminal-progress/run-checks.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../terminal-progress/run-checks.ts")>()),
	runChecks: (options: RunChecksOptions): Promise<boolean> => {
		checks.runs.push(options);
		return Promise.resolve(checks.passed);
	},
}));

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

describe("pre-commit cli", () => {
	beforeEach(() => {
		checks.runs = [];
		spawnSync.mockReset();
	});

	it("formats and lints the staged files, and passes the commit when they pass", async () => {
		spawnSync.mockReturnValue(spawnResult(0, "apps/web/a.ts\n"));
		checks.passed = true;

		const run = await runCli(load);

		expect(checks.runs.at(0)?.checks.map((check) => check.id)).toEqual(["lint-staged"]);
		expect(spawnSync.mock.calls.at(0)?.at(1)).toEqual(["diff", "--cached", "--name-only", "--diff-filter=ACMR"]);
		expect(run.exitCode).toBe(0);
	});

	it("also checks the generated security SQL when the commit touches its sources, and blocks a failing commit", async () => {
		const [input = ""] = settings.securitySql.inputs;
		spawnSync.mockReturnValue(spawnResult(0, `${input.replace(/\*+.*$/u, "")}policies.ts\n`));
		checks.passed = false;

		const run = await runCli(load);

		expect(checks.runs.at(0)?.checks.map((check) => check.id)).toEqual(["lint-staged", "security-sql"]);
		expect(run.exitCode).toBe(1);
	});
});
