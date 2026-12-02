import type { SpawnSyncReturns } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const COMMIT = "a".repeat(40);
const load = (): Promise<object> => import("../gate-cli.ts");

/** The Droplet answers every command with success unless a test says otherwise, by command and first argument. */
function droplet(failures: Readonly<Record<string, SpawnSyncReturns<string>>> = {}): void {
	spawnSync.mockImplementation((command, args) => {
		const key = command === "git" ? `git ${args.at(2) ?? ""}` : command;
		return failures[key] ?? spawnResult(0);
	});
}

describe("deploy gate-cli", () => {
	let root: string;

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), "deploy-gate-"));
		spawnSync.mockReset();
		droplet();
		vi.stubEnv("DEPLOY_ROOT", root);
		vi.stubEnv("SSH_ORIGINAL_COMMAND", `deploy ${COMMIT}`);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("unpacks a commit on main into its release and runs that release's deploy, then frees the lock", async () => {
		const run = await runCli(load);

		expect(run).toMatchObject({ exitCode: 0, stdout: `Deploying ${COMMIT}\n` });
		const commands = spawnSync.mock.calls.map(([command, args]) => [command, args.at(0)]);
		expect(commands).toEqual([
			["git", "-C"],
			["git", "-C"],
			["git", "-C"],
			["sh", "-c"],
			["mv", "-T"],
			["node", path.join(root, "releases", COMMIT, "packages/tooling/src/deploy/release-cli.ts")],
		]);
		expect(readFileSync(path.join(root, "releases", `${COMMIT}.partial`, "REVISION"), "utf8")).toBe(`${COMMIT}\n`);
		expect(existsSync(path.join(root, "deploy.lock"))).toBe(false);
	});

	it("reuses a release already unpacked", async () => {
		mkdirSync(path.join(root, "releases", COMMIT), { recursive: true });

		await runCli(load);

		expect(spawnSync.mock.calls.map(([command]) => command)).toEqual(["git", "git", "git", "node"]);
	});

	it.each(["cat-file", "merge-base"])("refuses a commit that is not on main (git %s fails)", async (check) => {
		droplet({ [`git ${check}`]: spawnResult(1) });

		const run = await runCli(load);

		expect(run).toMatchObject({ exitCode: 1, stderr: `${COMMIT} is not a commit on main.\n` });
	});

	it("fails with the command that failed, or the signal that stopped it", async () => {
		droplet({ "git fetch": spawnResult(128) });
		const failed = await runCli(load);
		expect(failed.exitCode).toBe(1);
		expect(failed.stderr).toMatch(/fetch .* exited with 128\n$/u);

		spawnSync.mockReturnValue({ ...spawnResult(null), signal: "SIGKILL" });
		const killed = await runCli(load);
		expect(killed.exitCode).toBe(1);
		expect(killed.stderr).toMatch(/exited with SIGKILL\n$/u);
	});

	it("rolls back to the previous release without building", async () => {
		vi.stubEnv("SSH_ORIGINAL_COMMAND", "rollback");
		const previous = path.join(root, "releases", "b".repeat(40));
		mkdirSync(previous, { recursive: true });
		symlinkSync(previous, path.join(root, "previous"));

		const run = await runCli(load);

		expect(run).toMatchObject({ exitCode: 0, stdout: `Rolling back to ${"b".repeat(40)}\n` });
		expect(spawnSync.mock.calls.at(0)?.at(1)).toEqual([path.join(previous, "packages/tooling/src/deploy/release-cli.ts"), "--activate-only"]);
	});

	it("cannot roll back without a previous release", async () => {
		vi.stubEnv("SSH_ORIGINAL_COMMAND", "rollback");

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1, stderr: "There is no previous release to roll back to.\n" });
	});

	it("refuses a second deploy while one is running", async () => {
		mkdirSync(path.join(root, "deploy.lock"));

		const run = await runCli(load);

		expect(run.exitCode).toBe(3);
		expect(run.stderr).toContain("Another deploy is running");
		expect(spawnSync).not.toHaveBeenCalled();
	});

	it("refuses a command it does not know", async () => {
		vi.stubEnv("SSH_ORIGINAL_COMMAND", "rm -rf /");

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 2, stderr: "Refused: too many arguments.\n" });
	});

	it.each([undefined, "relative/root"])("needs an absolute deploy root (got %s)", async (value) => {
		vi.stubEnv("DEPLOY_ROOT", value);

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 2 });
	});
});
