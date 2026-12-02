import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { toolingConfig } from "../../../../../tooling.config.ts";
import { runCli } from "../../__tests__/cli-harness.ts";

const load = (): Promise<object> => import("../cli.ts");
const [FIRST_EXAMPLE = ""] = toolingConfig.envExampleFiles;

/** A checkout holding only the first tracked example file, with these lines; the others are absent. */
function checkout(lines: readonly string[]): void {
	const root = mkdtempSync(path.join(tmpdir(), "env-example-secrets-"));
	const file = path.join(root, FIRST_EXAMPLE);
	mkdirSync(path.dirname(file), { recursive: true });
	writeFileSync(file, lines.join("\n"));
	vi.spyOn(process, "cwd").mockReturnValue(root);
}

describe("env-example-secrets cli", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("passes placeholders, documented fixtures, comments and lines that set nothing", async () => {
		checkout([
			"# JWT_ACCESS_SECRET=a real one goes here",
			"",
			"not an assignment",
			"JWT_ACCESS_SECRET=change-me-run-pnpm-secrets-generate",
			"RESEND_API_KEY='re_xxxxxxxx'",
			'SMTP_PASSWORD=""',
			"PORT=8080",
			"DATABASE_URL=postgresql://app@localhost/app",
		]);

		const run = await runCli(load);

		expect(run).toMatchObject({ exitCode: undefined, stdout: "Secret scan passed for tracked .env.example files.\n" });
	});

	it("names every line that looks like a real credential, by its key or by its value", async () => {
		checkout([`WEBHOOK_SECRET="${"Zq9!".repeat(8)}"`, `SESSION_TOKEN=${"a".repeat(64)}`, `STRIPE_KEY=sk_live_${"A".repeat(24)}`, `RESEND_API_KEY=re_${"AbC123".repeat(4)}`]);

		const run = await runCli(load);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe(
			[
				"Secret scan failed — replace likely real credentials with placeholders:",
				`  - ${FIRST_EXAMPLE}:WEBHOOK_SECRET`,
				`  - ${FIRST_EXAMPLE}:SESSION_TOKEN`,
				`  - ${FIRST_EXAMPLE}:STRIPE_KEY`,
				`  - ${FIRST_EXAMPLE}:RESEND_API_KEY`,
				"",
			].join("\n"),
		);
	});

	it("still lets a sensitive key hold a plain placeholder token", async () => {
		checkout(["ADMIN_PASSWORD=dev-password", "SMTP_PASSWORD=mailpit"]);

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: undefined });
	});
});
