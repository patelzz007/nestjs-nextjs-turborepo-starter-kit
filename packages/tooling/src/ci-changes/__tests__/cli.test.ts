import type { SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

describe("ci-changes cli", () => {
	let output: string;

	beforeEach(() => {
		spawnSync.mockReset();
		output = path.join(mkdtempSync(path.join(tmpdir(), "ci-changes-")), "github-output");
	});

	it("runs every job for a push, without asking git", async () => {
		const run = await runCli(load, ["--event", "push", "--base", "origin/main", "--output", output]);

		expect(spawnSync).not.toHaveBeenCalled();
		expect(run.stdout).toBe("push: 0 changed file(s); code changed, every job runs\n");
		expect(readFileSync(output, "utf8")).toBe("code=true\n");
	});

	it("skips the code jobs for a pull request that only changes documentation", async () => {
		spawnSync.mockReturnValue(spawnResult(0, "docs/a.md\nREADME.md\n"));

		const run = await runCli(load, ["--event", "pull_request", "--base", "origin/main", "--output", output]);

		expect(spawnSync.mock.calls.at(0)?.at(0)).toBe("git");
		expect(run.stdout).toBe("pull_request: 2 changed file(s); documentation only, the code jobs skip\n");
		expect(readFileSync(output, "utf8")).toBe("code=false\n");
	});

	it("prints the answer alone when there is no output file", async () => {
		spawnSync.mockReturnValue(spawnResult(0, "apps/web/a.ts\n"));

		const run = await runCli(load, ["--event", "pull_request", "--base", "origin/main"]);

		expect(run.stdout).toContain("code changed");
		expect(run.exitCode).toBeUndefined();
	});

	it("fails the job with git's own words and code when git diff fails, and with 1 when git was killed", async () => {
		spawnSync.mockReturnValue(spawnResult(128, "", "fatal: bad revision\n"));
		const failed = await runCli(load, ["--event", "pull_request", "--base", "origin/missing"]);
		expect(failed).toMatchObject({ exitCode: 128, stderr: "fatal: bad revision\n" });

		spawnSync.mockReturnValue(spawnResult(null, "", "killed\n"));
		await expect(runCli(load, ["--event", "pull_request", "--base", "origin/main"])).resolves.toMatchObject({ exitCode: 1 });
	});
});
