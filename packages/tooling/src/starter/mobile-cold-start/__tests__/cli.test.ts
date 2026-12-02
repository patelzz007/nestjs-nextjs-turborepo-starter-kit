import type { SpawnSyncReturns } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const budgets = vi.hoisted((): { coldStartMs: number } => ({ coldStartMs: 900 }));
vi.mock("node:fs", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:fs")>()),
	readFileSync: (): string => JSON.stringify({ android: { coldStartMs: budgets.coldStartMs, measuredMedianMs: 700, measuredOn: "Pixel 8", measuredAt: "2026-11-01" } }),
}));

const CONFIG = JSON.stringify({ android: { package: "com.acme.app" } });
const load = (): Promise<object> => import("../cli.ts");

/** Each launch answers with the next of `times` (null: a launch that reports no time). */
function launches(times: readonly (number | null)[]): void {
	const queue = [...times];
	spawnSync.mockImplementation((command, args) => {
		if (command === "npx") {
			return spawnResult(0, CONFIG);
		}
		if (args.includes("start")) {
			const ms = queue.shift();
			return ms === null || ms === undefined ? spawnResult(0, "Status: timeout\n") : spawnResult(0, `Status: ok\nTotalTime: ${String(ms)}\n`);
		}
		return spawnResult(0);
	});
}

describe("mobile-cold-start cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
		vi.spyOn(Atomics, "wait").mockReturnValue("timed-out");
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("launches the app five times from cold and prints the median, a failed launch with why", async () => {
		launches([700, 650, null, 800, 720]);

		const run = await runCli(load);

		expect(run.stdout).toContain("cold start 3/5: failed (status timeout)");
		expect(run.stdout).toContain("com.acme.app: median cold start 710 ms over 4 launches\n");
		expect(run.exitCode).toBeUndefined();
	});

	it("passes the check within the budget and fails it over", async () => {
		launches([700, 700, 700, 700, 700]);
		budgets.coldStartMs = 900;
		await expect(runCli(load, ["--check"])).resolves.toMatchObject({ exitCode: 0 });

		launches([950, 950, 950, 950, 950]);
		const over = await runCli(load, ["--check"]);
		expect(over.exitCode).toBe(1);
		expect(over.stdout).toContain("✗ budget 900 ms");
	});

	it("stops with Expo's words when the app's config cannot be read", async () => {
		spawnSync.mockReturnValue(spawnResult(1, "", "no app.json\n"));
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1, stderr: "no app.json\n" });

		spawnSync.mockReturnValue(spawnResult(null, "", ""));
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1 });
	});
});
