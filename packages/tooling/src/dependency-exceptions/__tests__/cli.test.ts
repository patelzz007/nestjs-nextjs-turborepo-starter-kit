import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const workspace = vi.hoisted((): { yaml: string } => ({ yaml: "" }));
vi.mock("node:fs", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:fs")>()),
	readFileSync: (): string => workspace.yaml,
}));

const load = (): Promise<object> => import("../cli.ts");

const ADVISORY = `auditConfig:
  ignoreGhsas:
    # Unreachable from our code: no untrusted input reaches it.
    # review-by: 2026-12-01
    - GHSA-aaaa-bbbb-cccc
minimumReleaseAgeExclude:
  # A security fix. Delete this entry on or after 2026-12-05.
  - left-pad@2.0.0
`;
const ONE_ENTRY = `minimumReleaseAgeExclude:
  # A security fix. Delete this entry on or after 2026-12-05.
  - left-pad@2.0.0
`;

describe("dependency-exceptions cli", () => {
	beforeEach(() => {
		workspace.yaml = "";
	});

	it("says every entry is fine on a day before any is due", async () => {
		workspace.yaml = ADVISORY;

		const run = await runCli(load, ["--today", "2026-11-21"]);

		expect(run.exitCode).toBeUndefined();
		expect(run.stdout).toBe("Dependency exceptions OK on 2026-11-21: 2 entries, none due.\n");
	});

	it("counts a single entry as one entry", async () => {
		workspace.yaml = ONE_ENTRY;

		const run = await runCli(load, ["--today", "2026-11-21"]);

		expect(run.stdout).toContain(": 1 entry, none due");
	});

	it("lists what to do with each entry that is due, and fails", async () => {
		workspace.yaml = ADVISORY;

		const run = await runCli(load, ["--today", "2027-06-01"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("✗ GHSA-aaaa-bbbb-cccc (accepted-advisory, dated 2026-12-01): re-check the advisory");
		expect(run.stderr).toContain("✗ left-pad@2.0.0 (cooldown-exception, dated 2026-12-05): the version is past the cooldown");
	});

	it("fails on an entry without a written reason or a date", async () => {
		workspace.yaml = "minimumReleaseAgeExclude:\n  - left-pad@2.0.0\n";

		const run = await runCli(load, ["--today", "2026-11-21"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^✗ /u);
	});

	it("uses today's date when none is given", async () => {
		const run = await runCli(load);

		expect(run.stdout).toContain(`on ${new Date().toISOString().slice(0, 10)}`);
	});

	it.each([[["--today"]], [["--today", "21/11/2026"]]])("refuses %j as a date", async (argv) => {
		await expect(runCli(load, argv)).resolves.toMatchObject({ exitCode: 64, stderr: "--today must be a YYYY-MM-DD date\n" });
	});
});
