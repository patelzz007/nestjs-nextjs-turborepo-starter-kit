import type { SpawnSyncReturns } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readlinkSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCli, spawnResult, type CliRun } from "../../__tests__/cli-harness.ts";
import { DOCS_RELEASE_FILES, DOCS_RELEASES_KEPT } from "../docs-deploy-plan.ts";

/** A small size cap, so an upload over it is a few bytes, not a gigabyte. */
const SIZE_CAP = 32;
vi.mock("../docs-deploy-plan.ts", async (importOriginal) => ({ ...(await importOriginal<typeof import("../docs-deploy-plan.ts")>()), MAX_DOCS_RELEASE_BYTES: 32 }));

const tar = vi.hoisted((): { entries: string; unpacked: readonly string[] } => ({ entries: "", unpacked: [] }));
const spawnSync = vi.hoisted(() => vi.fn<(command: string, args: readonly string[]) => SpawnSyncReturns<string>>());
vi.mock("node:child_process", () => ({ spawnSync }));

const COMMIT = "d".repeat(40);
const UPLOAD = Buffer.from("docs release tarball");
const load = (): Promise<object> => import("../docs-gate-cli.ts");

function sha256Of(bytes: Buffer): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** `tar` lists `tar.entries` and unpacks `tar.unpacked` into the release; `pm2` reloads. */
function droplet(): void {
	spawnSync.mockImplementation((command, args) => {
		if (command === "tar" && args.at(0) === "-tzf") {
			return spawnResult(0, tar.entries);
		}
		if (command === "tar") {
			const release = args.at(3) ?? "";
			for (const file of tar.unpacked) {
				mkdirSync(path.dirname(path.join(release, file)), { recursive: true });
				writeFileSync(path.join(release, file), "");
			}
		}
		return spawnResult(0);
	});
}

/** The docs server: serving `serving` (a commit) once asked, every page ok unless `brokenPage`. */
function server(serving: () => string, brokenPage = false): void {
	vi.stubGlobal("fetch", (url: string): Promise<Response> => {
		if (url.endsWith("/release.json")) {
			return Promise.resolve(new Response(JSON.stringify({ commit: serving() })));
		}
		return Promise.resolve(new Response(null, { status: brokenPage ? 500 : 200 }));
	});
}

function receive(upload: Buffer = UPLOAD): Promise<CliRun> {
	Object.defineProperty(process, "stdin", { configurable: true, value: Readable.from([upload]) });
	return runCli(load, [], { until: (run) => run.exitCode !== undefined || run.stdout.includes("is live") });
}

describe("deploy docs-gate-cli", () => {
	const realStdin = process.stdin;
	let root: string;

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), "docs-gate-"));
		tar.entries = DOCS_RELEASE_FILES.join("\n");
		tar.unpacked = DOCS_RELEASE_FILES;
		spawnSync.mockReset();
		droplet();
		server(() => COMMIT);
		vi.stubGlobal("setTimeout", (done: () => void): NodeJS.Immediate => setImmediate(done));
		vi.stubEnv("DEPLOY_ROOT", root);
		vi.stubEnv("SSH_ORIGINAL_COMMAND", `receive ${COMMIT} ${sha256Of(UPLOAD)}`);
	});

	afterEach(() => {
		Object.defineProperty(process, "stdin", { configurable: true, value: realStdin });
		vi.unstubAllGlobals();
		vi.unstubAllEnvs();
	});

	it("checks and unpacks the upload, switches to it, and keeps it as the last good release once it serves", async () => {
		const old = Array.from({ length: DOCS_RELEASES_KEPT + 1 }, (_unused, index) => path.join(root, "docs-releases", String(index).repeat(40)));
		old.forEach((release, index) => {
			mkdirSync(release, { recursive: true });
			utimesSync(release, index, index);
		});

		const run = await receive();

		expect(run).toMatchObject({ exitCode: undefined, stdout: `Docs ${COMMIT} is live.\n` });
		expect(readlinkSync(path.join(root, "docs-current"))).toBe(path.join(root, "docs-releases", COMMIT));
		expect(readlinkSync(path.join(root, "docs-last-good"))).toBe(path.join(root, "docs-releases", COMMIT));
		expect(existsSync(old.at(0) ?? "")).toBe(false);
		expect(existsSync(path.join(root, "docs-deploy.lock"))).toBe(false);
	});

	it("refuses an upload whose hash does not match", async () => {
		await expect(receive(Buffer.from("something else"))).resolves.toMatchObject({ exitCode: 1, stderr: "The upload's SHA-256 does not match.\n" });
	});

	it("stops an upload over the size cap", async () => {
		const big = Buffer.alloc(SIZE_CAP + 1);
		vi.stubEnv("SSH_ORIGINAL_COMMAND", `receive ${COMMIT} ${sha256Of(big)}`);

		await expect(receive(big)).resolves.toMatchObject({ exitCode: 1, stderr: "The upload is larger than the size cap.\n" });
	});

	it("refuses an archive with a path outside the release, or one missing a required file", async () => {
		tar.entries = "../../etc/passwd\n";
		await expect(receive()).resolves.toMatchObject({ exitCode: 1, stderr: "The upload holds an unsafe path: ../../etc/passwd\n" });

		tar.entries = DOCS_RELEASE_FILES.join("\n");
		tar.unpacked = [];
		await expect(receive()).resolves.toMatchObject({ exitCode: 1, stderr: `The upload is missing ${DOCS_RELEASE_FILES.at(0) ?? ""}.\n` });
	});

	it("fails with tar's words when tar fails", async () => {
		spawnSync.mockReturnValue(spawnResult(2, "", "not gzip\n"));

		const run = await receive();

		expect(run.exitCode).toBe(1);
		expect(run.stderr).toBe(`tar -tzf ${path.join(root, "docs-releases", `${COMMIT}.tar.gz`)} failed: not gzip\n\n`);
	});

	it("rolls back to the previous release when the new one does not serve, and says whether that one came back", async () => {
		const previous = path.join(root, "docs-releases", "e".repeat(40));
		mkdirSync(previous, { recursive: true });
		symlinkSync(previous, path.join(root, "docs-current"));

		server(() => "e".repeat(40));
		const restored = await receive();
		expect(restored).toMatchObject({ exitCode: 1, stderr: "The new release failed its health check. Rolled back.\n" });
		expect(readlinkSync(path.join(root, "docs-current"))).toBe(previous);

		server(() => COMMIT, true);
		const down = await receive();
		expect(down.stderr).toBe("The new release failed its health check, and the rollback did not come up. See the manual recovery steps in the guide.\n");
	});

	it("cannot roll back the first docs release", async () => {
		vi.stubGlobal("fetch", (): Promise<Response> => Promise.reject(new Error("ECONNREFUSED")));

		const run = await receive();

		expect(run.stderr).toBe("The new release failed its health check, and there is no earlier release to go back to.\n");
	});

	it("refuses a second deploy while one is running, a command it does not know, and a relative root", async () => {
		mkdirSync(path.join(root, "docs-deploy.lock"));
		const busy = await receive();
		expect(busy.exitCode).toBe(3);
		expect(busy.stderr).toContain("Another docs deploy is running");

		vi.stubEnv("SSH_ORIGINAL_COMMAND", "deploy");
		await expect(receive()).resolves.toMatchObject({ exitCode: 2, stderr: "Refused: expected `receive <full commit sha> <sha256>`.\n" });

		vi.stubEnv("DEPLOY_ROOT", "relative");
		await expect(receive()).resolves.toMatchObject({ exitCode: 2 });
	});
});
