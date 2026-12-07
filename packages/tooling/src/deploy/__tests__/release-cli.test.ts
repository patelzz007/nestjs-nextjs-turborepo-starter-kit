import type { SpawnSyncReturns } from "node:child_process";
import { mkdirSync, mkdtempSync, readlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult, type CliRun } from "../../__tests__/cli-harness.ts";
import { PLATFORM_APPS, RELEASES_TO_KEEP, requiredEnvFiles } from "../deploy-plan.ts";

/** The release being activated: this checkout. */
const RELEASE = path.resolve(import.meta.dirname, "../../../../..");

/**
 * The deploy root lives in a temp folder; the release is this checkout, which must not change. Every write
 * outside the temp folder (the release's env links and `.deployed-at`) is recorded instead of made.
 */
const outside = vi.hoisted((): { writes: string[] } => ({ writes: [] }));
vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs")>();
	const { tmpdir: temporaryFolder } = await import("node:os");
	/** Runs `write` when the file is in the temp folder; otherwise only records what would have been written. */
	const guarded = (name: string, file: string, write: () => void): void => {
		if (file.startsWith(temporaryFolder())) {
			write();
			return;
		}
		outside.writes.push(`${name} ${file}`);
	};
	return {
		...actual,
		rmSync: (file: string, options?: import("node:fs").RmOptions): void => {
			guarded("rm", file, () => {
				actual.rmSync(file, options);
			});
		},
		writeFileSync: (file: string, content: string): void => {
			guarded("write", file, () => {
				actual.writeFileSync(file, content);
			});
		},
		symlinkSync: (target: string, link: string): void => {
			guarded("link", link, () => {
				actual.symlinkSync(target, link);
			});
		},
	};
});

const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const load = (): Promise<object> => import("../release-cli.ts");
const OLD_RELEASE_NAME = "c".repeat(40);

function release(argv: readonly string[] = []): Promise<CliRun> {
	return runCli(load, argv, { until: (run) => run.exitCode !== undefined || run.stdout.includes("✓ Deployed") });
}

describe("deploy release-cli", () => {
	let root: string;
	const fetch = vi.fn<typeof globalThis.fetch>();

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), "deploy-release-"));
		for (const file of requiredEnvFiles(path.join(root, "shared", "env"))) {
			mkdirSync(path.dirname(file), { recursive: true });
			writeFileSync(file, "");
		}
		mkdirSync(path.join(root, "releases"), { recursive: true });
		outside.writes = [];
		spawnSync.mockReset();
		spawnSync.mockReturnValue(spawnResult(0));
		fetch.mockReset();
		fetch.mockResolvedValue(new Response(null, { status: 200 }));
		vi.stubGlobal("fetch", fetch);
		// The health checks' pause between attempts, made immediate.
		vi.stubGlobal("setTimeout", (done: () => void): NodeJS.Immediate => setImmediate(done));
		vi.stubEnv("DEPLOY_ROOT", root);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	/** A release that was live before this one, as `current` points at it. */
	function liveRelease(): string {
		const live = path.join(root, "releases", OLD_RELEASE_NAME);
		mkdirSync(live, { recursive: true });
		writeFileSync(path.join(root, "current"), "");
		return live;
	}

	it("builds the release, switches to it, keeps the old one as previous, checks health and prunes old releases", async () => {
		const live = path.join(root, "releases", OLD_RELEASE_NAME);
		mkdirSync(live, { recursive: true });
		const { symlinkSync } = await import("node:fs");
		symlinkSync(live, path.join(root, "current"));
		const names = Array.from({ length: RELEASES_TO_KEEP + 2 }, (_unused, index) => String(index).repeat(40).slice(0, 40));
		names.forEach((name, index) => {
			mkdirSync(path.join(root, "releases", name));
			utimesSync(path.join(root, "releases", name), index, index);
		});

		const run = await release();

		expect(spawnSync.mock.calls.map(([command, args]) => `${command} ${args.at(0) ?? ""}`)).toEqual([
			"pnpm install",
			"pnpm turbo",
			// build security doctor, migrate, reference data, security doctor: all before the switch
			"pnpm --filter",
			"pnpm --filter",
			"pnpm --filter",
			"pnpm --filter",
			"pm2 startOrReload",
			"pm2 save",
		]);
		expect(readlinkSync(path.join(root, "current"))).toBe(RELEASE);
		expect(readlinkSync(path.join(root, "previous"))).toBe(live);
		expect(outside.writes).toContain(`write ${path.join(RELEASE, ".deployed-at")}`);
		expect(outside.writes).toContain(`link ${path.join(RELEASE, "apps", "api", ".env")}`);
		expect(run.stdout).toContain(`✓ ${PLATFORM_APPS.at(0)?.app ?? ""} is up`);
		expect(run.stdout).toMatch(/Pruning release 0{40}\n/u);
		expect(run.stdout).toContain("✓ Deployed");
	});

	it("only switches and reloads with --activate-only, the first release ever", async () => {
		const run = await release(["--activate-only"]);

		expect(spawnSync.mock.calls.map(([command]) => command)).toEqual(["pm2", "pm2"]);
		expect(run.stdout).toContain("✓ Deployed");
	});

	it("changes nothing live when the build fails", async () => {
		spawnSync.mockReturnValueOnce(spawnResult(1));

		const run = await release();

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe("Build failed; nothing live was changed. pnpm install --frozen-lockfile --prefer-offline exited with 1\n");
	});

	it("rolls back to the live release when the new one is unhealthy, and says whether that one recovered", async () => {
		const live = path.join(root, "releases", OLD_RELEASE_NAME);
		mkdirSync(live, { recursive: true });
		const { symlinkSync } = await import("node:fs");
		symlinkSync(live, path.join(root, "current"));
		fetch.mockResolvedValue(new Response(null, { status: 503 }));

		const unhealthy = await release(["--activate-only"]);

		expect(unhealthy.exitCode).toBe(1);
		expect(unhealthy.stderr).toContain(`Rolling back to ${live}`);
		expect(unhealthy.stderr).toContain("Rolled back, but the previous release is unhealthy too");
		expect(readlinkSync(path.join(root, "current"))).toBe(live);

		const answers = { count: 0 };
		fetch.mockImplementation(() => {
			answers.count += 1;
			// The new release never answers; the old one does once it is back.
			return answers.count <= 60 ? Promise.reject(new Error("ECONNREFUSED")) : Promise.resolve(new Response(null, { status: 200 }));
		});
		const recovered = await release(["--activate-only"]);
		expect(recovered.stderr).toContain("Rolled back; the previous release is healthy.");
	});

	it("cannot roll back the first release, nor a redeploy of the live one", async () => {
		spawnSync.mockReturnValue(spawnResult(null));
		const first = await release(["--activate-only"]);
		expect(first.exitCode).toBe(1);
		expect(first.stderr).toContain("pm2 startOrReload");
		expect(first.stderr).toContain("The release is unhealthy and there is no earlier release to return to.");

		const { symlinkSync, rmSync } = await import("node:fs");
		rmSync(path.join(root, "current"), { force: true });
		symlinkSync(RELEASE, path.join(root, "current"));
		const again = await release(["--activate-only"]);
		expect(again.stderr).toContain("there is no earlier release to return to");
	});

	it("needs every env file", async () => {
		const [first = ""] = requiredEnvFiles(path.join(root, "shared", "env"));
		const { rmSync } = await import("node:fs");
		rmSync(first);

		const run = await release();

		expect(run).toMatchObject({ exitCode: 1, stderr: `Missing ${first}: create it as the deployment guide's step 10 says.\n` });
	});

	it("needs an absolute deploy root", async () => {
		vi.stubEnv("DEPLOY_ROOT", "relative");

		await expect(release()).resolves.toMatchObject({ exitCode: 2 });
	});

	it("treats a plain file where current should be as no live release", async () => {
		liveRelease();

		const run = await release(["--activate-only"]);

		expect(run.stdout).toContain("✓ Deployed");
	});
});
