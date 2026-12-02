import type { SpawnSyncReturns } from "node:child_process";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const CONFIG = JSON.stringify({ android: { package: "com.acme.app" } });

/** Answers each command as a phone with Metro reachable would. */
function answers(overrides: Readonly<Record<string, SpawnSyncReturns<string>>> = {}): void {
	spawnSync.mockImplementation((command) => overrides[command] ?? (command === "npx" ? spawnResult(0, CONFIG) : spawnResult(0)));
}

const load = (): Promise<object> => import("../cli.ts");

describe("mobile-device-tests cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
	});

	it("links the phone to Metro, then runs the Maestro flows with the app's id and the caller's options", async () => {
		answers({ maestro: spawnResult(0) });

		const run = await runCli(load, ["--", "--include-tags", "smoke"]);

		expect(spawnSync.mock.calls.map((call) => call.at(0))).toEqual(["npx", "adb", "maestro"]);
		expect(spawnSync.mock.calls.at(2)?.at(1)).toEqual(expect.arrayContaining(["APP_ID=com.acme.app", "--include-tags", "smoke"]));
		expect(run.exitCode).toBe(0);
	});

	it("warns when the phone cannot be linked, and still runs the flows", async () => {
		answers({ adb: spawnResult(1), maestro: spawnResult(null) });

		const run = await runCli(load);

		expect(run.stderr).toContain("Couldn't link the phone to Metro");
		expect(run.exitCode).toBe(1);
	});

	it("stops with Expo's words when the app's config cannot be read", async () => {
		answers({ npx: spawnResult(2, "", "config error\n") });
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 2, stderr: "config error\n" });

		answers({ npx: spawnResult(null, "", "killed\n") });
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1 });
		expect(spawnSync.mock.calls.map((call) => call.at(0))).not.toContain("maestro");
	});
});
