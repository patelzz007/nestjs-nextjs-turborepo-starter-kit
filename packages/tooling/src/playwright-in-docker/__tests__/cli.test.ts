import type { SpawnSyncReturns } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

/** A workspace with a resolvable @playwright/test of the given version. */
function workspace(version: string): string {
	const root = mkdtempSync(path.join(tmpdir(), "playwright-in-docker-"));
	const playwright = path.join(root, "node_modules/@playwright/test");
	mkdirSync(playwright, { recursive: true });
	writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "suite" }));
	writeFileSync(
		path.join(playwright, "package.json"),
		JSON.stringify({ name: "@playwright/test", version, exports: { "./package.json": "./package.json", "./cli": "./cli.js" } }),
	);
	writeFileSync(path.join(playwright, "cli.js"), "");
	return root;
}

describe("playwright-in-docker cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("runs the workspace's suite in Playwright's image of the same version, forwarding the ports asked for", async () => {
		vi.spyOn(process, "cwd").mockReturnValue(workspace("1.60.0"));
		vi.stubEnv("ADMIN_E2E_BASE_URL", "http://localhost:3001");
		spawnSync.mockReturnValue(spawnResult(0));

		const run = await runCli(load, ["ADMIN_E2E_", "--forward", "3001", "--", "--grep", "visual"]);

		const [command, args = []] = spawnSync.mock.calls.at(0) ?? [];
		expect(command).toBe("docker");
		expect(args.join(" ")).toContain("mcr.microsoft.com/playwright:v1.60.0");
		expect(args.join(" ")).toContain("ADMIN_E2E_BASE_URL");
		expect(args.join(" ")).toContain("3001:3001");
		expect(args.join(" ")).toContain("--grep visual");
		expect(run.exitCode).toBe(0);
		vi.unstubAllEnvs();
	});

	it("fails when docker was stopped by a signal", async () => {
		vi.spyOn(process, "cwd").mockReturnValue(workspace("1.60.0"));
		spawnSync.mockReturnValue(spawnResult(null));

		await expect(runCli(load, ["WEB_E2E_"])).resolves.toMatchObject({ exitCode: 1 });
	});

	it("runs as root on a system without user ids", async () => {
		vi.spyOn(process, "cwd").mockReturnValue(workspace("1.60.0"));
		const getuid = process.getuid;
		const getgid = process.getgid;
		Object.defineProperty(process, "getuid", { configurable: true, value: undefined });
		Object.defineProperty(process, "getgid", { configurable: true, value: undefined });
		spawnSync.mockReturnValue(spawnResult(0));

		await runCli(load, ["WEB_E2E_"]);

		Object.defineProperty(process, "getuid", { configurable: true, value: getuid });
		Object.defineProperty(process, "getgid", { configurable: true, value: getgid });
		const [, args = []] = spawnSync.mock.calls.at(0) ?? [];
		expect(args.join(" ")).toContain("--user 0:0");
	});

	it("needs the suite's environment prefix", async () => {
		const run = await runCli(load, ["--"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("Usage:");
		expect(spawnSync).not.toHaveBeenCalled();
	});
});
