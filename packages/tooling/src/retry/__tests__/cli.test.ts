import type { SpawnSyncReturns } from "node:child_process";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[], options: object) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

const USAGE = "retry: node packages/tooling/src/retry/cli.ts [--attempts N] [--delay-ms N] -- <command> [args...]\n";

describe("retry cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
	});

	it("runs the command once, its output shown as it runs, when it succeeds", async () => {
		spawnSync.mockReturnValue(spawnResult(0));

		const run = await runCli(load, ["--", "pnpm", "install", "--frozen-lockfile"]);

		expect(run).toMatchObject({ exitCode: undefined, stdout: "" });
		expect(spawnSync).toHaveBeenCalledTimes(1);
		expect(spawnSync).toHaveBeenCalledWith("pnpm", ["install", "--frozen-lockfile"], { stdio: "inherit" });
	});

	it("tries again after a failure, and succeeds", async () => {
		spawnSync.mockReturnValueOnce(spawnResult(1)).mockReturnValueOnce(spawnResult(0));

		const run = await runCli(load, ["--delay-ms", "0", "--", "go", "install", "example.com/tool@v1"]);

		expect(run.exitCode).toBeUndefined();
		expect(run.stdout).toBe("::warning title=Retrying an install::go install example.com/tool@v1 failed (try 1 of 3, exit 1); trying again in 0 s\n");
		expect(spawnSync).toHaveBeenCalledTimes(2);
	});

	it("exits with the command's own status once every try failed", async () => {
		spawnSync.mockReturnValue(spawnResult(7));

		const run = await runCli(load, ["--attempts", "2", "--delay-ms", "0", "--", "pnpm", "exec", "playwright", "install"]);

		expect(run.exitCode).toBe(7);
		expect(run.stdout).toContain("::error title=Install failed::pnpm exec playwright install failed 2 times (last exit 7)");
		expect(spawnSync).toHaveBeenCalledTimes(2);
	});

	it("exits 1 when a signal ended the command, or it could not start", async () => {
		spawnSync.mockReturnValue(spawnResult(null));

		const run = await runCli(load, ["--attempts", "1", "--", "no-such-installer"]);

		expect(run.exitCode).toBe(1);
	});

	it.each([
		[["pnpm", "install"]],
		[["--"]],
		[["--attempts", "0", "--", "pnpm", "install"]],
		[["--attempts", "--", "pnpm", "install"]],
		[["--delay-ms", "-1", "--", "pnpm", "install"]],
		[["--delay-ms", "1.5", "--", "pnpm", "install"]],
	])("refuses %j", async (argv) => {
		const run = await runCli(load, argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe(USAGE);
		expect(spawnSync).not.toHaveBeenCalled();
	});
});
