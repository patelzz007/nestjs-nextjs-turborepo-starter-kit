import type { SpawnSyncReturns } from "node:child_process";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../../__tests__/cli-harness.ts";

const disk = vi.hoisted((): { existing: Set<string>; written: Map<string, string>; folders: string[] } => ({ existing: new Set(), written: new Map(), folders: [] }));
vi.mock("node:fs", () => ({
	existsSync: (file: string): boolean => [...disk.existing].some((existing) => file.endsWith(existing)),
	mkdirSync: (folder: string): void => {
		disk.folders.push(folder);
	},
	writeFileSync: (file: string, content: string): void => {
		disk.written.set(file, content);
	},
}));

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

describe("scaffold-context cli", () => {
	beforeEach(() => {
		disk.existing.clear();
		disk.written.clear();
		disk.folders = [];
		spawnSync.mockReset();
	});

	it("writes the new context's files, formats them and prints the next steps", async () => {
		spawnSync.mockReturnValue(spawnResult(0));

		const run = await runCli(load, ["--", "loyalty-tiers"]);

		expect([...disk.written.keys()].every((file) => file.includes("apps/api/src/contexts/loyalty-tiers/"))).toBe(true);
		expect(disk.written.size).toBeGreaterThan(0);
		expect(run.stdout).toContain("created apps/api/src/contexts/loyalty-tiers/");
		expect(spawnSync.mock.calls.at(0)?.at(1)).toEqual(expect.arrayContaining(["oxfmt", "src/contexts/loyalty-tiers"]));
		expect(run.stdout).toMatch(/\nNext:\n {2}1\. /u);
		expect(run.exitCode).toBeUndefined();
	});

	it("says how to format the files when the formatter fails", async () => {
		spawnSync.mockReturnValue(spawnResult(1));

		const run = await runCli(load, ["loyalty-tiers"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("pnpm --filter @workspace/api format");
	});

	it("refuses to touch a context that exists", async () => {
		disk.existing.add("apps/api/src/contexts/rewards");

		const run = await runCli(load, ["rewards"]);

		expect(run).toMatchObject({ exitCode: 1, stderr: "apps/api/src/contexts/rewards already exists: nothing written.\n" });
		expect(disk.written.size).toBe(0);
	});

	it("asks for a name", async () => {
		const run = await runCli(load);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("Usage: pnpm scaffold:context <name>");
	});
});
