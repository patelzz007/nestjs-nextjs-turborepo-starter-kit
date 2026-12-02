import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const BASELINE = JSON.stringify({ baseline: "20260101000000_init", reason: "squashed before launch", since: "2026-01-01" });
const MERGE_BASE = "0123456789abcdef0123";

interface Git {
	/** `ls-tree -d` of the migrations folder, by ref. */
	directories: Record<string, string>;
	/** Whether the baseline file exists at each ref. */
	baselineAt: Record<string, boolean>;
	diff: string;
	untracked: string;
	calls: string[][];
}
const git = vi.hoisted((): Git => ({ directories: {}, baselineAt: {}, diff: "", untracked: "", calls: [] }));
vi.mock("node:child_process", () => ({
	execFileSync: (_file: string, args: readonly string[]): string => {
		git.calls.push([...args]);
		const [command = "", first = "", second = ""] = args;
		if (command === "merge-base") {
			return `${MERGE_BASE}\n`;
		}
		if (command === "ls-tree" && first === "-d") {
			return git.directories[second.split(":").at(0) ?? ""] ?? "";
		}
		if (command === "ls-tree") {
			return git.baselineAt[second] === true ? "apps/api/prisma/migrations-baseline.json\n" : "";
		}
		if (command === "show") {
			return BASELINE;
		}
		if (command === "diff") {
			return git.diff;
		}
		return git.untracked;
	},
}));

const workingTree = vi.hoisted((): { directories: string[]; baseline: boolean } => ({ directories: [], baseline: false }));
vi.mock("node:fs", () => ({
	readdirSync: (): { name: string; isDirectory: () => boolean }[] => [
		...workingTree.directories.map((name) => ({ name, isDirectory: (): boolean => true })),
		{ name: "migration_lock.toml", isDirectory: (): boolean => false },
	],
	existsSync: (): boolean => workingTree.baseline,
	readFileSync: (): string => BASELINE,
}));

const verdict = vi.hoisted((): { violations: { path: string; reason: string }[]; notices: string[] } => ({ violations: [], notices: [] }));
vi.mock("../migration-history.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../migration-history.ts")>()),
	checkMigrationHistory: (): typeof verdict => verdict,
}));

const load = (): Promise<object> => import("../cli.ts");

describe("migration-history cli", () => {
	beforeEach(() => {
		git.directories = { [MERGE_BASE]: "20260101000000_init\n", HEAD: "20260101000000_init\n20260201000000_add\n" };
		git.baselineAt = { [MERGE_BASE]: false, HEAD: true };
		git.diff = "A\tapps/api/prisma/migrations/20260201000000_add/migration.sql\n";
		git.untracked = "";
		git.calls = [];
		verdict.violations = [];
		verdict.notices = [];
	});

	it("says the history is intact against the base, naming the baseline", async () => {
		const run = await runCli(load, ["--base", "origin/main"]);

		expect(run.stdout).toBe(
			"Migration history intact against origin/main (merge base 0123456789ab, baseline 20260101000000_init): 1 changed file(s), no committed migration changed.\n",
		);
		expect(run.exitCode).toBeUndefined();
	});

	it("notes a moved baseline as a GitHub warning, and says when there is no baseline", async () => {
		git.baselineAt = { [MERGE_BASE]: false, HEAD: false };
		verdict.notices = ["The baseline moved to 20260101000000_init."];

		const run = await runCli(load, ["--base", "origin/main"]);

		expect(run.stdout).toContain("::warning title=Migration baseline moved::The baseline moved to 20260101000000_init.\n");
		expect(run.stdout).toContain(", no baseline):");
	});

	it("lists every committed migration that changed, and fails", async () => {
		verdict.violations = [{ path: "20260101000000_init/migration.sql", reason: "modified" }];

		const run = await runCli(load, ["--base", "origin/main"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("  - apps/api/prisma/migrations/20260101000000_init/migration.sql: modified\n");
		expect(run.stderr).toContain("Committed migrations are immutable.");
	});

	it("compares the working tree, its untracked migrations included, for a local run", async () => {
		workingTree.directories = ["20260101000000_init", "20260301000000_local"];
		workingTree.baseline = true;
		git.untracked = "apps/api/prisma/migrations/20260301000000_local/migration.sql\n";

		const run = await runCli(load, ["--base", "origin/main", "--working-tree"]);

		expect(git.calls).toContainEqual(["diff", "--name-status", "--no-renames", MERGE_BASE, "--", "apps/api/prisma/migrations"]);
		expect(run.stdout).toContain("2 changed file(s)");

		workingTree.baseline = false;
		await expect(runCli(load, ["--base", "origin/main", "--working-tree"])).resolves.toMatchObject({ exitCode: undefined });
	});

	it.each([[[]], [["--base"]], [["--base", "--working-tree"]]])("needs a base ref: %j", async (argv) => {
		const run = await runCli(load, argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe("check-migration-history failed: missing --base <ref> (e.g. origin/main)\n");
	});
});
