import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { runCli, type CliRun } from "../../__tests__/cli-harness.ts";
import { settings } from "../../shared/settings.ts";
import { BudgetsSchema } from "../budgets.ts";

/** Each Next app has one route, `/`, whose one chunk is `chunk.js`; the build manifest is read on the way. */
vi.mock("../next-routes.ts", () => ({
	readNextRouteChunks: async (buildDir: string, reader: { readText: (file: string) => Promise<string> }): Promise<Map<string, string[]>> => {
		await reader.readText(path.join(buildDir, "chunk.js"));
		return new Map([["/", ["chunk.js"]]]);
	},
}));

/** The mobile export's sizes, read the way the real reader reads them. */
vi.mock("../sizes.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../sizes.ts")>()),
	readExpoBundleSizes: async (
		exportDir: string,
		_platforms: readonly string[],
		reader: { readText: (file: string) => Promise<string>; fileSize: (file: string) => Promise<number> },
	): Promise<Map<string, number>> => {
		await reader.readText(path.join(exportDir, "bundle.hbc"));
		return new Map([["ios", await reader.fileSize(path.join(exportDir, "bundle.hbc"))]]);
	},
}));

const load = (): Promise<object> => import("../cli.ts");

/** Runs the check until it has said something: it reads and compresses real files first. */
function check(argv: readonly string[]): Promise<CliRun> {
	return runCli(load, argv, { until: (run) => run.stdout.length + run.stderr.length > 0 });
}

/** A built repository: each Next app's chunk and the mobile bundle. */
function builtRepository(): string {
	const root = mkdtempSync(path.join(tmpdir(), "bundle-budget-"));
	for (const app of settings.nextApps) {
		mkdirSync(path.join(root, "apps", app, ".next"), { recursive: true });
		writeFileSync(path.join(root, "apps", app, ".next", "chunk.js"), "console.log('a page');\n".repeat(20));
	}
	mkdirSync(path.join(root, "apps/mobile/dist"), { recursive: true });
	writeFileSync(path.join(root, "apps/mobile/dist/bundle.hbc"), "x".repeat(2048));
	mkdirSync(path.join(root, "budgets"), { recursive: true });
	return root;
}

function budgetsOf(root: string): string {
	return path.join(root, settings.budgets.bundle);
}

describe("bundle-budget cli", () => {
	it("writes a baseline from what it measured", async () => {
		const root = builtRepository();

		const run = await check(["--write-baseline", "--cwd", root]);

		expect(run.stdout).toBe("Wrote budgets/bundle.json (measured × headroom, rounded up to KiB). Commit it.\n");
		expect(Object.keys(BudgetsSchema.parse(JSON.parse(readFileSync(budgetsOf(root), "utf8"))))).toEqual([...settings.nextApps, "mobile"]);
	});

	it("passes every entry within its budget", async () => {
		const root = builtRepository();
		await check(["--write-baseline", "--cwd", root]);

		const run = await check(["--cwd", root]);

		expect(run.exitCode).toBeUndefined();
		expect(run.stdout).toMatch(/^✓ web \/: [\d.]+ KiB \/ budget [\d.]+ KiB$/mu);
	});

	it("fails an entry over budget, one without a budget and a budget for a route that is gone", async () => {
		const root = builtRepository();
		writeFileSync(budgetsOf(root), JSON.stringify({ web: { "/": 1, "/gone": 1024 }, admin: {}, merchant: { "/": 999_999 }, mobile: { ios: 999_999 } }));

		const run = await check(["--cwd", root]);

		expect(run.stdout).toMatch(/^✗ web \/: [\d.]+ KiB \/ budget 0\.0 KiB — over$/mu);
		expect(run.stdout).toContain("✗ web /gone: — / budget 1.0 KiB — stale-budget");
		expect(run.stdout).toMatch(/^✗ admin \/: [\d.]+ KiB \/ budget — — missing-budget$/mu);
		expect(run.stderr).toBe("\n3 bundle budget failure(s). A deliberate increase is an edit of budgets/bundle.json in the same PR.\n");
		expect(run.exitCode).toBe(1);
	});

	it("says how to create the budgets file when it cannot read it", async () => {
		const root = builtRepository();

		const run = await check(["--cwd", root]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^bundle:check failed: cannot read budgets\/bundle\.json \(ENOENT.*\); generate it with `pnpm tools bundle:check --write-baseline`\n$/u);
	});
});
