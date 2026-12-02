import type { SpawnSyncReturns } from "node:child_process";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../../__tests__/cli-harness.ts";

const ROOT = path.resolve(import.meta.dirname, "../../../../../..");

/** The repository's files in memory, by path relative to the root. */
const repo = vi.hoisted((): { files: Map<string, string> } => ({ files: new Map() }));
vi.mock("node:fs", () => {
	const relativeOf = (full: string): string => full.slice(ROOT.length + 1);
	return {
		readFileSync: (full: string): string => repo.files.get(relativeOf(full)) ?? "",
		readdirSync: (full: string): string[] => {
			const prefix = `${relativeOf(full)}/`;
			const names = [...repo.files.keys()].filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length).split("/").at(0) ?? "");
			return [...new Set(names)];
		},
		statSync: (full: string): { isDirectory: () => boolean } => ({ isDirectory: (): boolean => !repo.files.has(relativeOf(full)) }),
	};
});

interface LayerInput {
	readonly migrations: readonly string[];
	readonly tests: readonly string[];
	readonly adminSources: readonly string[];
}
const layers = vi.hoisted((): { done: boolean; fields: string[]; inputs: LayerInput[] } => ({ done: true, fields: [], inputs: [] }));
vi.mock("../certification-check.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../certification-check.ts")>()),
	certificationLayers: (field: string, input: LayerInput): { layer: string; done: boolean; hint: string }[] => {
		layers.fields.push(field);
		layers.inputs.push(input);
		return [
			{ layer: "contract", done: true, hint: "" },
			{ layer: "admin", done: layers.done, hint: "add the field to the form" },
		];
	},
}));

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../cli.ts");

describe("certification-check cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
		layers.fields = [];
		layers.inputs = [];
		repo.files = new Map([
			["apps/api/prisma/migrations/1_init/migration.sql", "CREATE TABLE x;"],
			["apps/api/prisma/migrations/1_init/README.md", "notes"],
			["apps/admin/contexts/catalog/form.tsx", "export const Form = 1;"],
			["apps/admin/contexts/catalog/__tests__/form.test.tsx", "it('works')"],
			["apps/admin/contexts/catalog/node_modules/pkg/index.ts", "ignored"],
			["apps/admin/contexts/catalog/.next/x.ts", "ignored"],
			["apps/admin/contexts/catalog/dist/x.ts", "ignored"],
		]);
	});

	it("finds the migrations, tests and admin sources, skipping build output and dependencies", async () => {
		layers.done = true;

		await runCli(load, ["--no-gate"]);

		const [input] = layers.inputs;
		expect(input?.migrations).toEqual(["CREATE TABLE x;"]);
		expect(input?.tests).toEqual(["it('works')"]);
		expect(input?.adminSources).toEqual(["export const Form = 1;"]);
	});

	it("lists every layer, with a hint for each still to do, and fails", async () => {
		layers.done = false;

		const run = await runCli(load, ["--", "--field", "tagline"]);

		expect(layers.fields).toEqual(["tagline"]);
		expect(run.stdout).toContain("Certification exercise: `tagline` on the sample category");
		expect(run.stdout).toContain("  ✓ contract  \n");
		expect(run.stdout).toContain("  ✗ admin       add the field to the form\n");
		expect(run.stdout).toContain("1 layer(s) still to do.");
		expect(run.exitCode).toBe(1);
	});

	it("checks badgeColor by default, and an empty field name when --field has none", async () => {
		await runCli(load, ["--no-gate"]);
		await runCli(load, ["--no-gate", "--field"]);

		expect(layers.fields).toEqual(["badgeColor", ""]);
	});

	it("stops before the gate when asked to", async () => {
		layers.done = true;

		const run = await runCli(load, ["--no-gate"]);

		expect(run).toMatchObject({ exitCode: 0 });
		expect(run.stdout).toContain("Every layer is there. Run without --no-gate for the full gate.");
		expect(spawnSync).not.toHaveBeenCalled();
	});

	it("runs the whole gate in order once every layer is there", async () => {
		layers.done = true;
		spawnSync.mockReturnValue(spawnResult(0));

		const run = await runCli(load);

		expect(spawnSync.mock.calls.map((call) => call.at(1)?.at(-1))).toEqual(["format", "lint", "typecheck", "test", "test:e2e", "ci:local"]);
		expect(run.stdout).toContain("✓ Every layer is there and the gate passes: ready for review.");
	});

	it("stops at the first gate step that fails", async () => {
		layers.done = true;
		spawnSync.mockReturnValueOnce(spawnResult(0)).mockReturnValueOnce(spawnResult(1));

		const run = await runCli(load);

		expect(spawnSync).toHaveBeenCalledTimes(2);
		expect(run.stdout).toContain("✗ lint failed: fix it and run again.");
		expect(run.exitCode).toBe(1);
	});
});
