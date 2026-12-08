import type { SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../__tests__/cli-harness.ts";
import { MANIFEST_PATH, SYNC_BRANCH_PREFIX } from "../docs-guard.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

interface Repository {
	readonly diff?: SpawnSyncReturns<string>;
	readonly manifestBefore?: string | null;
	readonly manifestAfter?: string | null;
}

/** git as the pull request's checkout answers: its diff, and the manifest on each side (null: not there). */
function repository({ diff = spawnResult(0, ""), manifestBefore = null, manifestAfter = null }: Repository): void {
	spawnSync.mockImplementation((_command, args) => {
		const [subcommand, target = ""] = args;
		if (subcommand === "diff") {
			return diff;
		}
		const manifest = target.startsWith("HEAD:") ? manifestAfter : manifestBefore;
		return manifest === null ? spawnResult(128, "", "not there") : spawnResult(0, manifest);
	});
}

describe("docs-guard cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
		vi.stubEnv("PR_AUTHOR", "a-person");
		vi.stubEnv("PR_BODY", "");
		vi.stubEnv("PR_BRANCH", "feature/x");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("passes a person's documentation-only pull request", async () => {
		repository({ diff: spawnResult(0, "M\tdocs/guide.md\n") });

		const run = await runCli(load, ["check", "--base", "origin/develop"]);

		expect(spawnSync.mock.calls.at(0)?.at(1)).toEqual(["diff", "--name-status", "--no-renames", "origin/develop...HEAD"]);
		expect(run.exitCode).toBeUndefined();
	});

	it("asks a person's code change for a Docs: line, and passes it once the body has one", async () => {
		repository({ diff: spawnResult(0, "M\tapps/web/a.ts\n") });
		const missing = await runCli(load);
		expect(missing.exitCode).toBe(1);
		expect(missing.stderr).toContain('Add a line to the pull request: "Docs: updated in <link>"');

		vi.stubEnv("PR_BODY", "Docs: not needed, a refactor.");
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: undefined });
	});

	it("never asks a bot for a Docs: line", async () => {
		vi.stubEnv("PR_AUTHOR", "dependabot[bot]");
		repository({ diff: spawnResult(0, "M\tapps/web/a.ts\n") });

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: undefined });
	});

	it("refuses a person's edit of a generated file when Notion owns the docs", async () => {
		vi.stubEnv("DOCS_SYNC_ENABLED", "true");
		repository({ diff: spawnResult(0, `M\t${MANIFEST_PATH}\n`) });

		const run = await runCli(load);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe(`These files are generated: edit them in their writing tool.\n${MANIFEST_PATH}\n`);
	});

	it("lets a person edit any docs file when Git owns them (the sync is off)", async () => {
		const manifest = JSON.stringify({ entries: [{ sourceId: "p-1", slug: "guide", section: null, order: null, filePath: "docs/guide.md" }] });
		repository({ diff: spawnResult(0, `M\tdocs/guide.md\nM\t${MANIFEST_PATH}\n`), manifestBefore: manifest, manifestAfter: manifest });

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: undefined, stderr: "" });
	});

	it("lets the sync's branch change only what it owns", async () => {
		vi.stubEnv("PR_BRANCH", `${SYNC_BRANCH_PREFIX}run-1`);
		repository({ diff: spawnResult(0, "M\tapps/web/a.ts\n") });

		const run = await runCli(load);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("The sync may only change what it owns, not:");
	});

	it("passes the sync's branch when it changes nothing", async () => {
		vi.stubEnv("PR_BRANCH", `${SYNC_BRANCH_PREFIX}run-1`);
		repository({});

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: undefined, stderr: "" });
	});

	it("classifies a sync that changes nothing as routine, and one that reaches outside as needing a person", async () => {
		const output = path.join(mkdtempSync(path.join(tmpdir(), "docs-guard-")), "out");
		repository({});
		const routine = await runCli(load, ["classify", "--output", output]);
		expect(routine.stdout).toBe("Routine edit: it may merge by itself.\n");

		repository({ diff: spawnResult(0, "M\tapps/web/a.ts\n") });
		const person = await runCli(load, ["classify", "--output", output]);
		expect(person.stdout).toMatch(/^Needs a person:\n {2}/u);
		expect(readFileSync(output, "utf8")).toBe("routine=true\nroutine=false\n");

		await expect(runCli(load, ["classify"])).resolves.toMatchObject({ exitCode: undefined });
	});

	it("fails when it cannot compare with the base branch", async () => {
		repository({ diff: spawnResult(128, "", "unknown revision") });

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1, stderr: "Could not compare with origin/main.\n" });
	});

	it("reads the manifest the pull request carries", async () => {
		repository({ manifestBefore: JSON.stringify({ entries: [] }), manifestAfter: JSON.stringify({ entries: [] }) });

		await runCli(load);

		expect(spawnSync.mock.calls.map((call) => call.at(1)?.at(1))).toContain(`HEAD:${MANIFEST_PATH}`);
	});
});
