import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const load = (): Promise<object> => import("../cli.ts");
const OWNER_ONLY = 0o600;
const PERMISSION_BITS = 0o777;

function envFile(): string {
	return path.join(mkdtempSync(path.join(tmpdir(), "api-ci-env-")), ".env");
}

describe("api-ci-env cli", () => {
	it("writes a multi-tenant env file only its owner can read, masking every secret first", async () => {
		const out = envFile();

		const run = await runCli(load, ["--out", out, "--database-url", "postgres://ci@localhost/app", "--tenancy-mode", "multi", "--mask-secrets"]);

		expect(run.stdout).toMatch(/^::add-mask::/mu);
		expect(run.stdout).toMatch(new RegExp(`wrote ${out} \\(\\d+ settings, tenancy multi\\)\\n$`, "u"));
		expect(readFileSync(out, "utf8")).toContain("postgres://ci@localhost/app");
		expect(statSync(out).mode & PERMISSION_BITS).toBe(OWNER_ONLY);
	});

	it("writes a single-tenant file with its default tenant, and leaves the secrets visible when not asked to mask them", async () => {
		const out = envFile();
		const tenantId = "019b76da-a800-7000-8000-0000000000c1";

		const run = await runCli(load, ["--out", out, "--database-url", "postgres://ci@localhost/app", "--tenancy-mode", "single", "--default-tenant-id", tenantId]);

		expect(run.stdout).not.toContain("::add-mask::");
		expect(readFileSync(out, "utf8")).toContain(tenantId);
	});

	it("treats an empty default tenant as none", async () => {
		const out = envFile();

		await runCli(load, ["--out", out, "--database-url", "postgres://ci@localhost/app", "--tenancy-mode", "multi", "--default-tenant-id", ""]);

		expect(readFileSync(out, "utf8")).not.toMatch(/^DEFAULT_TENANT_ID=./mu);
	});

	it("stops before writing anything without a database URL", async () => {
		const out = envFile();

		await expect(runCli(load, ["--out", out, "--tenancy-mode", "multi"])).rejects.toThrow("apiCiEnv needs a database URL");
	});

	it.each([[["--tenancy-mode", "multi"]], [["--out", "x", "--tenancy-mode", "other"]]])("prints the usage for %j", async (argv) => {
		const run = await runCli(load, argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^usage: /u);
	});
});
