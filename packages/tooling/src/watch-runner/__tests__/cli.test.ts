import { beforeEach, describe, expect, it, vi } from "vitest";

import { runCli } from "../../__tests__/cli-harness.ts";
import type { SpawnLike, WatchCommand } from "../watch-runner.ts";

interface WatchRun {
	readonly commands: readonly WatchCommand[];
	readonly spawn: SpawnLike;
}

const watch = vi.hoisted((): { runs: WatchRun[]; result: () => Promise<number> } => ({ runs: [], result: () => Promise.resolve(0) }));
vi.mock("../watch-runner.ts", async (importOriginal) => ({
	...(await importOriginal<typeof import("../watch-runner.ts")>()),
	runWatchers: (options: WatchRun): Promise<number> => {
		watch.runs.push(options);
		return watch.result();
	},
}));

const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", () => ({ spawn }));

const load = (): Promise<object> => import("../cli.ts");

describe("watch-runner cli", () => {
	beforeEach(() => {
		watch.runs = [];
		spawn.mockReset();
	});

	it("runs each command line as a watcher, its output piped, and ends with the watchers' code", async () => {
		watch.result = (): Promise<number> => Promise.resolve(130);

		const run = await runCli(load, ["tsc --watch", "vite build --watch"]);

		expect(watch.runs.at(0)?.commands.map((command) => command.file)).toEqual(["tsc", "vite"]);
		watch.runs.at(0)?.spawn("tsc", ["--watch"]);
		expect(spawn).toHaveBeenCalledWith("tsc", ["--watch"], { stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
		expect(run.exitCode).toBe(130);
	});

	it("fails with the reason when the watchers cannot run", async () => {
		watch.result = (): Promise<number> => Promise.reject(new Error("spawn ENOENT"));

		await expect(runCli(load, ["missing"])).resolves.toMatchObject({ exitCode: 1, stderr: "watch-runner failed: spawn ENOENT\n" });
	});
});
