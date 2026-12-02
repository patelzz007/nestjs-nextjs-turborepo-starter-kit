import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";

const load = (): Promise<object> => import("../cli.ts");

describe("app-secrets cli", () => {
	it("prints a fresh block for a new env file, with how to update an existing one", async () => {
		const run = await runCli(load);

		expect(run.stdout).toMatch(/^JWT_ACCESS_SECRET=/mu);
		expect(run.stdout).toContain("# Paste into a NEW apps/api/.env.");
		expect(run.exitCode).toBeUndefined();
	});

	it("updates an existing env file in place and says what changed", async () => {
		const file = path.join(mkdtempSync(path.join(tmpdir(), "app-secrets-")), ".env");
		writeFileSync(file, "PORT=8080\n");

		const run = await runCli(load, [file]);

		expect(readFileSync(file, "utf8")).toMatch(/^PORT=8080$/mu);
		expect(readFileSync(file, "utf8")).toMatch(/^JWT_ACCESS_SECRET=/mu);
		expect(run.stdout.length).toBeGreaterThan(0);
	});

	it("fails with the reason when the env file cannot be read", async () => {
		const run = await runCli(load, [path.join(tmpdir(), "no-such-folder", ".env")]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^secrets:generate failed: ENOENT/u);
	});
});
