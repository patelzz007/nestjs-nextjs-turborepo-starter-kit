import type { SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";
import { DIAGNOSTIC_COMMANDS } from "../ci-diagnostics.ts";

/** What spawnSync really returns: for a command that could not start, no stdout or stderr at all (its types say otherwise). */
type SpawnOutcome = Omit<SpawnSyncReturns<string>, "stdout" | "stderr"> & { readonly stdout?: string; readonly stderr?: string };

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnOutcome>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

/** A fresh folder for one run's files. */
function freshFolder(): string {
	return mkdtempSync(path.join(tmpdir(), "ci-diagnostics-"));
}

describe("ci-diagnostics cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
	});

	it("records every command into the folder and says when the kernel killed nothing", async () => {
		spawnSync.mockImplementation((command) => spawnResult(0, command === "free" ? "Mem: 15990 2000 13990\n" : `${command} output\n`));
		const outDir = path.join(freshFolder(), "diagnostics");

		const run = await runCli(load, ["--out", outDir]);

		expect(run.exitCode).toBeUndefined();
		expect(readdirSync(outDir).sort()).toStrictEqual(DIAGNOSTIC_COMMANDS.map(({ file }) => file).sort());
		expect(readFileSync(path.join(outDir, "disk.txt"), "utf8")).toBe("$ df --human-readable\ndf output\n");
		expect(run.stdout).toContain("::notice title=No out-of-memory kill::");
		expect(run.stdout).toContain("Mem: 15990 2000 13990");
	});

	it("annotates a kernel out-of-memory kill as an error", async () => {
		spawnSync.mockImplementation((command) => spawnResult(0, command === "sudo" ? "[Mon Dec  8 10:26:05 2026] Out of memory: Killed process 4182 (node)\n" : ""));

		const run = await runCli(load, ["--out", freshFolder()]);

		expect(run.stdout).toContain("::error title=Kernel out-of-memory kill::[Mon Dec  8 10:26:05 2026] Out of memory: Killed process 4182 (node)");
	});

	it("records a command that could not start, without failing", async () => {
		// What spawnSync returns when the command is not installed: no output at all, and the error.
		spawnSync.mockReturnValue({ pid: 0, output: [], status: null, signal: null, error: new Error("spawnSync docker ENOENT") });
		const outDir = freshFolder();

		const run = await runCli(load, ["--out", outDir]);

		expect(run.exitCode).toBeUndefined();
		expect(readFileSync(path.join(outDir, "containers.txt"), "utf8")).toContain("[could not run: spawnSync docker ENOENT]");
	});

	it("warns, without failing the job a second time, when it cannot write the folder", async () => {
		spawnSync.mockReturnValue(spawnResult(0, ""));
		const aFile = path.join(freshFolder(), "a-file");
		writeFileSync(aFile, "");

		const run = await runCli(load, ["--out", path.join(aFile, "diagnostics")]);

		expect(run.exitCode).toBeUndefined();
		expect(run.stdout).toContain("::warning title=CI diagnostics incomplete::");
	});

	it.each([[[]], [["--out"]], [["--out", "--verbose"]]])("refuses %j: it needs a folder", async (argv) => {
		const run = await runCli(load, argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe("ci-diagnostics: pass --out <folder>\n");
		expect(spawnSync).not.toHaveBeenCalled();
	});
});
