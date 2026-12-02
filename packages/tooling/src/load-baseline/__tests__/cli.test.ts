import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, type CliRun } from "../../__tests__/cli-harness.ts";
import type { LoadBaselines, LoadRunResults } from "../load-baselines.ts";

const BASELINES_FILE = path.resolve(import.meta.dirname, "../../../../../budgets/load.json");

const BASELINES: LoadBaselines = {
	run: { name: "Nightly", shape: "CONSTANT", virtualUsers: 20, requestsPerSecond: 5, durationSeconds: 120, mixWeights: { "sign-in": 1 } },
	total: { p95Ms: 500, maxErrorPercent: 1 },
	groups: { auth: { description: "Signing in", steps: ["login"], p95Ms: 400, maxErrorPercent: 1, minRequests: 10 } },
	calibration: { measuredOn: "2026-11-04", source: "test", factor: 2, provisional: false },
};

function results(p95Ms: number): LoadRunResults {
	return {
		run: { id: "run-1", status: "PASSED", totalRequests: 20, failedRequests: 0, p95Ms, abortReason: null, error: null },
		steps: [{ step: "login", requests: 20, failures: 0, p95Ms }],
	};
}

/** The committed baselines are read and written in memory: a test never rewrites budgets/load.json. */
const baselinesFile = vi.hoisted((): { text: string; written: string | null } => ({ text: "", written: null }));
vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs/promises")>();
	return {
		...actual,
		readFile: (file: string, encoding: "utf8"): Promise<string> => (file === BASELINES_FILE ? Promise.resolve(baselinesFile.text) : actual.readFile(file, encoding)),
		writeFile: (file: string, content: string): Promise<void> => {
			if (file === BASELINES_FILE) {
				baselinesFile.written = content;
				return Promise.resolve();
			}
			return actual.writeFile(file, content);
		},
	};
});

const runs = vi.hoisted((): { targets: object[] } => ({ targets: [] }));
vi.mock("../load-baseline-run.ts", () => ({
	runLoadBaseline: ({ target, log }: { target: object; log: (line: string) => void }): Promise<object> => {
		runs.targets.push(target);
		log("signed in");
		return Promise.resolve({ run: { id: "run-9" }, steps: [] });
	},
}));

const load = (): Promise<object> => import("../cli.ts");

function command(argv: readonly string[]): Promise<CliRun> {
	return runCli(load, argv, { until: (run) => run.exitCode !== undefined });
}

function resultsFile(p95Ms: number): string {
	const file = path.join(mkdtempSync(path.join(tmpdir(), "load-baseline-")), "results.json");
	writeFileSync(file, JSON.stringify(results(p95Ms)));
	return file;
}

describe("load-baseline cli", () => {
	beforeEach(() => {
		baselinesFile.text = JSON.stringify(BASELINES);
		baselinesFile.written = null;
		runs.targets = [];
	});

	it("runs the baseline load test against the API and writes its results, creating the folder", async () => {
		const out = path.join(mkdtempSync(path.join(tmpdir(), "load-baseline-")), "nested/run.json");

		const run = await command(["run", "--out", out, "--api-url", "http://localhost:9090/"]);

		expect(runs.targets).toEqual([{ apiUrl: "http://localhost:9090", adminOrigin: "http://localhost:3001", email: "developer@example.com", password: "Developer@123" }]);
		expect(JSON.parse(readFileSync(out, "utf8"))).toEqual({ run: { id: "run-9" }, steps: [] });
		expect(run).toMatchObject({ exitCode: 0, stdout: `signed in\nResults written to ${out}\n` });
	});

	it("passes a run within its baselines, appending the report to the summary", async () => {
		const summary = path.join(mkdtempSync(path.join(tmpdir(), "load-baseline-")), "summary.md");

		const run = await command(["check", "--results", resultsFile(100), "--summary", summary]);

		expect(run.exitCode).toBe(0);
		expect(run.stdout).toContain("### Load-test baselines: passed");
		expect(readFileSync(summary, "utf8")).toBe(run.stdout);
	});

	it("fails a run over its baselines", async () => {
		const run = await command(["check", "--results", resultsFile(900)]);

		expect(run.exitCode).toBe(1);
		expect(run.stdout).toContain("### Load-test baselines: FAILED");
	});

	it("recalibrates the baselines from a run, marked provisional when asked", async () => {
		const run = await command(["check", "--results", resultsFile(100), "--write-baseline", "--source", "a laptop", "--provisional"]);

		expect(run.exitCode).toBe(0);
		expect(run.stdout).toBe(`Wrote ${BASELINES_FILE} (p95 × 2). Review the diff before committing it.\n`);
		expect(JSON.parse(baselinesFile.written ?? "{}")).toMatchObject({ calibration: { source: "a laptop", provisional: true } });
	});

	it("needs a source to recalibrate", async () => {
		const run = await command(["check", "--results", resultsFile(100), "--write-baseline"]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("--write-baseline needs --source");
		expect(baselinesFile.written).toBeNull();
	});

	it.each([[[]], [["deploy"]]])("prints the usage for %j", async (argv) => {
		const run = await command(argv);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^Usage: src\/load-baseline\/cli\.ts run /u);
	});
});
