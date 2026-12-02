import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";
import type { KitPair } from "../kit-compare.ts";

const ROOT = path.resolve(import.meta.dirname, "../../../../..");

/** A small pair over this package's own files: a folder holding skipped ones, single files and mappings that match nothing. */
const PAIR: KitPair = {
	name: "test",
	paths: [
		{ from: "packages/tooling/src/kit-compare/", to: "kit/" },
		{ from: "packages/tooling/", to: "tooling/" },
		{ from: "tooling.config.ts", to: "tooling.config.ts" },
		{ from: "no-such-file.ts", to: "no-such-file.ts" },
		{ from: "no-such-folder/", to: "nowhere/" },
	],
	specifiers: [],
	links: [],
};
vi.mock("../../shared/settings.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../../shared/settings.ts")>();
	return { settings: { ...actual.settings, kitPairs: { ...actual.settings.kitPairs, web: PAIR } } };
});

const load = (): Promise<object> => import("../cli.ts");

/** The sister repository: the config copied as it is, the kit's module changed, everything else missing. */
function sister(): string {
	const other = mkdtempSync(path.join(tmpdir(), "kit-compare-"));
	writeFileSync(path.join(other, "tooling.config.ts"), readFileSync(path.join(ROOT, "tooling.config.ts"), "utf8"));
	mkdirSync(path.join(other, "kit"), { recursive: true });
	writeFileSync(path.join(other, "kit/kit-compare.ts"), "changed\n");
	return other;
}

describe("kit-compare cli", () => {
	it("lists each file missing or different in the sister repository, missing first, and fails", async () => {
		const run = await runCli(load, [sister(), "--scope", "packages/tooling/src/kit-compare/"]);

		const lines = run.stdout.trim().split("\n");
		expect(lines.at(0)).toMatch(/^missing {3}packages\/tooling\/src\/kit-compare\//u);
		expect(lines).toContain("differs   packages/tooling/src/kit-compare/kit-compare.ts → kit/kit-compare.ts");
		expect(lines.at(-1)).toMatch(/^\d+ files compared, 0 the same, \d+ to settle$/u);
		expect(run.exitCode).toBe(1);
	});

	it("counts a file whose copy matches as the same, walking past dependencies and build output", async () => {
		const run = await runCli(load, [sister()]);

		expect(run.stdout).not.toContain("node_modules");
		expect(run.stdout).not.toContain("tooling.config.ts →");
		expect(run.stdout).toMatch(/files compared, 1 the same, /u);
	});

	it("passes when nothing in scope differs", async () => {
		const run = await runCli(load, [sister(), "--scope", "tooling.config.ts"]);

		expect(run).toMatchObject({ exitCode: 0, stdout: "1 files compared, 1 the same, 0 to settle\n" });
	});

	it("writes this repository's version of every file that differs into the sister repository", async () => {
		const other = sister();

		const run = await runCli(load, [other, "--scope", "packages/tooling/src/kit-compare/", "--sync"]);

		expect(readFileSync(path.join(other, "kit/kit-compare.ts"), "utf8")).toBe(readFileSync(path.join(ROOT, "packages/tooling/src/kit-compare/kit-compare.ts"), "utf8"));
		expect(existsSync(path.join(other, "kit/__tests__/cli.test.ts"))).toBe(true);
		expect(run.stdout).toContain("synced    packages/tooling/src/kit-compare/kit-compare.ts → kit/kit-compare.ts");
		expect(run.stdout).toMatch(/\d+ files written; run the sister repository's formatter and gates next\n$/u);
		expect(run.exitCode).toBe(0);
	});

	it("compares everything in scope when --scope has no folder", async () => {
		const run = await runCli(load, [sister(), "--scope"]);

		expect(run.stdout).toMatch(/files compared/u);
	});

	it.each([[[]], [["/no/such/sister/repository"]]])("prints the usage for %j", async (argv) => {
		const run = await runCli(load, argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^Usage: pnpm kit:compare /u);
	});
});
