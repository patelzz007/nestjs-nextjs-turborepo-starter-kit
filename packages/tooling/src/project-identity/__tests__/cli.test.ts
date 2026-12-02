import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const ROOT = path.resolve(import.meta.dirname, "../../../../..");

const disk = vi.hoisted(() => ({ files: new Map<string, string>(), writes: new Map<string, string>() }));
vi.mock("node:fs", () => ({
	existsSync: (file: string): boolean => disk.files.has(file),
	readFileSync: (file: string): string => disk.files.get(file) ?? "",
	writeFileSync: (file: string, content: string): void => {
		disk.writes.set(file, content);
	},
}));

interface Drift {
	targets: { readonly path: string; readonly next: string }[];
	reads: string[];
}
const drift = vi.hoisted((): Drift => ({ targets: [], reads: [] }));
vi.mock("../project-identity.ts", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../project-identity.ts")>();
	return {
		...actual,
		driftedTargets: (_identity: object, read: (relative: string) => string): { readonly path: string; readonly next: string }[] => {
			drift.reads.push(read("package.json"), read("missing.txt"));
			return drift.targets;
		},
	};
});

const load = (): Promise<object> => import("../cli.ts");

describe("project-identity cli", () => {
	beforeEach(() => {
		disk.files.clear();
		disk.writes.clear();
		disk.files.set(path.join(ROOT, "project.json"), JSON.stringify({ slug: "acme", displayName: "Acme" }));
		disk.files.set(path.join(ROOT, "package.json"), '{ "name": "acme" }');
		drift.targets = [];
		drift.reads = [];
	});

	it("reads each copy from the repository, a missing one as empty", async () => {
		await runCli(load, ["--check"]);

		expect(drift.reads).toEqual(['{ "name": "acme" }', ""]);
	});

	it("passes the check when every copy is applied", async () => {
		const run = await runCli(load, ["--check"]);

		expect(run).toMatchObject({ exitCode: undefined, stdout: '✓ project identity (acme, "Acme") is applied everywhere\n' });
	});

	it("fails the check, naming every copy out of date", async () => {
		drift.targets = [{ path: "compose.yml", next: "x" }];

		const run = await runCli(load, ["--check"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("  - compose.yml\nRun `pnpm project:sync`.");
		expect(disk.writes.size).toBe(0);
	});

	it("writes every copy out of date, or says there is nothing to update", async () => {
		drift.targets = [{ path: "compose.yml", next: "name: acme\n" }];
		const synced = await runCli(load);
		expect(disk.writes.get(path.join(ROOT, "compose.yml"))).toBe("name: acme\n");
		expect(synced.stdout).toBe('  updated compose.yml\n✓ applied acme / "Acme"\n');

		drift.targets = [];
		await expect(runCli(load)).resolves.toMatchObject({ stdout: "✓ nothing to update\n" });
	});
});
