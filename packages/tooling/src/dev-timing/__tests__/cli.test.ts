import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { runCli, type CliRun } from "../../__tests__/cli-harness.ts";
import { settings } from "../../shared/settings.ts";
import type { RunResult } from "../run-dev-timing.ts";

interface Call {
	readonly repoRoot: string;
	readonly mode: string;
	readonly logPath: string;
	readonly signal: AbortSignal;
}
const timing = vi.hoisted((): { calls: Call[]; errors: string[][]; onRun: () => void } => ({ calls: [], errors: [], onRun: () => undefined }));
vi.mock("../run-dev-timing.ts", () => ({
	runDevTiming: (call: Call): Promise<RunResult> => {
		timing.calls.push(call);
		timing.onRun();
		return Promise.resolve({
			mode: "warm",
			startedAt: Date.UTC(2026, 10, 23),
			measurements: [{ phase: "A", target: "dev", ms: 1200 }],
			apiBootPhases: [{ label: "modules", stepMs: 40, totalMs: 40 }],
			errors: timing.errors.shift() ?? [],
		});
	},
}));

const load = (): Promise<object> => import("../cli.ts");

function timed(argv: readonly string[]): Promise<CliRun> {
	return runCli(load, argv, { until: (run) => run.stdout.includes("\nWrote ") || run.stderr.includes("failed") });
}

describe("dev-timing cli", () => {
	let repoRoot: string;

	beforeEach(() => {
		repoRoot = mkdtempSync(path.join(tmpdir(), "dev-timing-"));
		timing.calls = [];
		timing.errors = [];
		timing.onRun = (): void => undefined;
	});

	/** The test process's own signal listeners, kept; only the command's are taken off after each test. */
	const ownInterruptListeners = process.listeners("SIGINT");
	const ownTerminateListeners = process.listeners("SIGTERM");

	afterEach(() => {
		for (const listener of process.listeners("SIGINT")) {
			if (!ownInterruptListeners.includes(listener)) {
				process.removeListener("SIGINT", listener);
			}
		}
		for (const listener of process.listeners("SIGTERM")) {
			if (!ownTerminateListeners.includes(listener)) {
				process.removeListener("SIGTERM", listener);
			}
		}
	});

	it("measures each run, prints the medians and the API's boot phases, and writes the results", async () => {
		const run = await timed(["--mode", "cold", "--runs", "2", "--cwd", repoRoot]);

		expect(timing.calls.map((call) => [call.mode, path.basename(call.logPath)])).toEqual([
			["cold", "cold-run-1.log"],
			["cold", "cold-run-2.log"],
		]);
		expect(run.stdout).toContain(`dev:timing — cold run 2/2 in ${repoRoot}\n`);
		expect(run.stdout).toContain("API markPhase (run started 2026-11-23T00:00:00.000Z): modules +40ms\n");
		const written = z
			.object({ mode: z.string(), repoRoot: z.string() })
			.parse(JSON.parse(readFileSync(path.join(repoRoot, settings.artifacts.devTiming, "latest.json"), "utf8")));
		expect(written).toEqual({ mode: "cold", repoRoot });
		expect(run.exitCode).toBeUndefined();
	});

	it("lists each run's errors and fails", async () => {
		timing.errors = [["phase B: the API never answered"]];

		const run = await timed(["--cwd", repoRoot]);

		expect(run.stderr).toBe("  ✗ phase B: the API never answered\n");
		expect(run.exitCode).toBe(1);
	});

	it("stops starting runs once interrupted", async () => {
		timing.onRun = (): void => {
			process.emit("SIGINT");
		};

		await timed(["--runs", "3", "--cwd", repoRoot]);

		expect(timing.calls).toHaveLength(1);
		expect(timing.calls.at(0)?.signal.reason).toEqual(new Error("interrupted by SIGINT"));
	});

	it("refuses an unknown mode", async () => {
		const run = await timed(["--mode", "lukewarm", "--cwd", repoRoot]);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toMatch(/^dev:timing failed: /u);
		expect(timing.calls).toEqual([]);
	});
});
