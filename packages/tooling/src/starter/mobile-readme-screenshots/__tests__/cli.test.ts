import type { SpawnSyncReturns } from "node:child_process";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult } from "../../../__tests__/cli-harness.ts";

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const shots = vi.hoisted((): { files: string[] } => ({ files: [] }));
vi.mock("node:fs", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:fs")>()),
	mkdtempSync: (): string => "/tmp/mobile-readme-test",
	readdirSync: (): string[] => shots.files,
}));

const CONFIG = JSON.stringify({ scheme: "acme", android: { package: "com.acme.app" } });
const load = (): Promise<object> => import("../cli.ts");

/** Answers each command as a connected phone would, with the given overrides by command name. */
function phone(overrides: Readonly<Record<string, SpawnSyncReturns<string>>> = {}): void {
	spawnSync.mockImplementation((command, args) => {
		const override = overrides[command];
		if (override !== undefined) {
			return override;
		}
		if (command === "npx") {
			return spawnResult(0, CONFIG);
		}
		return spawnResult(0, args.includes("get") ? "1\n" : "");
	});
}

describe("mobile-readme-screenshots cli", () => {
	beforeEach(() => {
		spawnSync.mockReset();
		shots.files = [];
		vi.stubEnv("MAESTRO_EMAIL", "owner@example.com");
		vi.stubEnv("MAESTRO_PASSWORD", "secret");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		vi.restoreAllMocks();
	});

	it("takes the screenshots with the phone quiet, puts the phone back, and converts each to the README's WebP", async () => {
		phone();
		shots.files = ["flow/takeScreenshot/mobile-home.png", "flow/takeScreenshot/mobile-rewards.png", "flow/log.txt"];
		const signals = vi.spyOn(process, "on");

		const run = await runCli(load, ["--theme", "Nord"]);

		const commands = spawnSync.mock.calls.map((call) => call.at(0));
		expect(commands.filter((command) => command === "cwebp")).toHaveLength(2);
		expect(run.stdout).toBe("docs/images/readme/mobile-home.webp\ndocs/images/readme/mobile-rewards.webp\n");
		expect(commands.indexOf("maestro")).toBeLessThan(commands.lastIndexOf("adb"));
		const [, handler] = signals.mock.calls.find(([signal]) => signal === "SIGINT") ?? [];
		expect(handler?.()).toBeUndefined();
	});

	it("keeps the README's screenshots when the flow fails, still putting the phone back", async () => {
		phone({ maestro: spawnResult(2) });

		const run = await runCli(load);

		expect(run.exitCode).toBe(2);
		expect(run.stderr).toContain("The flow failed; the screenshots it took are in /tmp/mobile-readme-test");
		expect(spawnSync.mock.calls.at(-1)?.at(0)).toBe("adb");
	});

	it("fails a flow that Maestro could not finish", async () => {
		phone({ maestro: spawnResult(null) });

		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1 });
	});

	it("fails a flow that passed without taking a screenshot", async () => {
		phone();

		const run = await runCli(load);

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toContain("no screenshot is in");
	});

	it("stops at the first screenshot that cannot be converted", async () => {
		shots.files = ["flow/takeScreenshot/mobile-home.png"];
		phone({ cwebp: spawnResult(3) });
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 3, stdout: "" });

		phone({ cwebp: spawnResult(null) });
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1 });
	});

	it("stops with Expo's words when the app's config cannot be read", async () => {
		phone({ npx: spawnResult(1, "", "bad config\n") });
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1, stderr: "bad config\n" });

		phone({ npx: spawnResult(null, "", "") });
		await expect(runCli(load)).resolves.toMatchObject({ exitCode: 1 });
	});
});
