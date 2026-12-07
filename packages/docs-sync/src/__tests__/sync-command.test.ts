import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { epochMs, type DocsSyncRunReport } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSource, SourceConfigurationError } from "../sources/create-source.ts";
import type { HttpFetch } from "../locked-download.ts";
import { runSync, type SyncOutcome } from "../run-sync.ts";
import { liveSyncCommandDependencies, SYNC_FAILED_EXIT_CODE, SyncCommand, type SyncCommandDependencies } from "../sync-command.ts";
import { FakeSource } from "./fakes.ts";

const REPORT: DocsSyncRunReport = {
	runId: "run-1",
	source: "NOTION",
	trigger: "MANUAL",
	status: "SUCCEEDED",
	converterVersion: 1,
	pagesProcessed: 2,
	pagesUnchanged: 3,
	pagesRemoved: 1,
	pagesHeldBack: 0,
	warnings: 0,
	heldBack: [],
	errorSummary: null,
	pullRequestUrl: null,
	commitSha: null,
	startedAt: epochMs(1),
	finishedAt: epochMs(2),
};

const BLOCKED: DocsSyncRunReport = {
	...REPORT,
	status: "BLOCKED",
	pagesHeldBack: 1,
	errorSummary: "Two pages share a slug.",
	heldBack: [{ sourceId: "page-a", title: "Page A", slug: null, sourceUrl: null, issues: [{ blockId: null, blockType: null, reason: "No title.", fix: "Add one." }] }],
};

const REPORT_PATH = ".artifacts/docs-sync/report.json";

interface Harness {
	readonly root: string;
	readonly lines: string[];
	readonly errors: string[];
	readonly sync: ReturnType<typeof vi.fn<SyncCommandDependencies["sync"]>>;
	readonly fetch: ReturnType<typeof vi.fn<HttpFetch>>;
	readonly command: (environment?: Readonly<Record<string, string>>, createSource?: SyncCommandDependencies["createSource"]) => SyncCommand;
}

/** A sync command over a fresh temporary repository, a fake source and recorded output. */
async function harness(outcome: SyncOutcome = { report: REPORT, warnings: [] }): Promise<Harness> {
	const root = await mkdtemp(path.join(tmpdir(), "docs-sync-command-"));
	const lines: string[] = [];
	const errors: string[] = [];
	const sync = vi.fn<SyncCommandDependencies["sync"]>().mockResolvedValue(outcome);
	const fetch = vi.fn<HttpFetch>().mockResolvedValue(new Response("{}", { status: 200 }));
	const command = (environment: Readonly<Record<string, string>> = {}, create: SyncCommandDependencies["createSource"] = (): FakeSource => new FakeSource()): SyncCommand =>
		new SyncCommand({
			repoRoot: root,
			environment,
			say: (line: string): void => {
				lines.push(line);
			},
			complain: (line: string): void => {
				errors.push(line);
			},
			createSource: create,
			sync,
			fetch,
			newRunId: (): string => "run-1",
			now: (): number => 7,
		});
	return { root, lines, errors, sync, fetch, command };
}

function savedReport(root: string): Promise<string> {
	return readFile(path.join(root, REPORT_PATH), "utf8");
}

describe("SyncCommand run", () => {
	it("runs a manual sync by default, saves the report and prints the counts", async () => {
		const { root, lines, sync, command } = await harness();

		await expect(command().execute([])).resolves.toBe(0);

		const [, , options] = sync.mock.calls.at(0) ?? [];
		expect(options).toMatchObject({ runId: "run-1", trigger: "MANUAL", full: false, adopt: false, defaultAuthor: "Platform Team" });
		expect(options?.now()).toBe(7);
		expect(JSON.parse(await savedReport(root))).toStrictEqual(REPORT);
		expect(lines).toStrictEqual(["Docs sync run-1: SUCCEEDED", "  written 2, unchanged 3, removed 1, held back 0"]);
	});

	it("reads every page on a nightly run, adopts on request, and names the default author from the environment", async () => {
		const { sync, command } = await harness();

		await command({ DOCS_DEFAULT_AUTHOR: "Docs Team" }).execute(["run", "--trigger", "NIGHTLY", "--adopt"]);

		expect(sync.mock.calls.at(0)?.at(2)).toMatchObject({ trigger: "NIGHTLY", full: true, adopt: true, defaultAuthor: "Docs Team" });
	});

	it("takes options with no subcommand as a run, and --full forces a full read", async () => {
		const { sync, command } = await harness();

		await command().execute(["--trigger", "WEBHOOK", "--full"]);

		expect(sync.mock.calls.at(0)?.at(2)).toMatchObject({ trigger: "WEBHOOK", full: true, adopt: false });
	});

	it("ends with 1 for a blocked run and prints why, each held-back page's issues and every warning", async () => {
		const { lines, command } = await harness({ report: BLOCKED, warnings: ["A cover image is large."] });

		await expect(command().execute(["run"])).resolves.toBe(SYNC_FAILED_EXIT_CODE);

		expect(lines).toStrictEqual([
			"Docs sync run-1: BLOCKED",
			"  written 2, unchanged 3, removed 1, held back 1",
			"  Two pages share a slug.",
			"  Held back: Page A",
			"    No title. Add one.",
			"  Warning: A cover image is large.",
		]);
	});

	it("ends with 1 for a failed run", async () => {
		const { command } = await harness({ report: { ...REPORT, status: "FAILED", errorSummary: "Notion timed out." }, warnings: [] });

		await expect(command().execute([])).resolves.toBe(SYNC_FAILED_EXIT_CODE);
	});

	it("explains a source that is not configured instead of throwing, and writes no report", async () => {
		const { root, errors, command } = await harness();
		const unconfigured = (): FakeSource => {
			throw new SourceConfigurationError("NOTION", ["NOTION_READ_TOKEN"]);
		};

		await expect(command({}, unconfigured).execute([])).resolves.toBe(SYNC_FAILED_EXIT_CODE);

		expect(errors).toStrictEqual([
			"The NOTION source needs these environment variables: NOTION_READ_TOKEN\nCopy packages/docs-sync/.env.example to packages/docs-sync/.env and fill it in.",
		]);
		await expect(savedReport(root)).rejects.toThrow("ENOENT");
	});

	it("throws any other failure: it is a bug, not a setup step", async () => {
		const { command } = await harness();

		await expect(command().execute(["--trigger", "HOURLY"])).rejects.toThrow("Invalid option");
	});
});

describe("SyncCommand report", () => {
	async function withSavedReport(): Promise<Harness> {
		const setup = await harness();
		await mkdir(path.join(setup.root, ".artifacts/docs-sync"), { recursive: true });
		await writeFile(path.join(setup.root, REPORT_PATH), JSON.stringify(REPORT));
		return setup;
	}

	it("adds the pull request and commit to the saved report, and says it was not sent when the API is not configured", async () => {
		const { root, lines, fetch, command } = await withSavedReport();

		await expect(command().execute(["report", "--pull-request-url", "https://github.com/o/r/pull/1", "--commit", "abc"])).resolves.toBe(0);

		expect(JSON.parse(await savedReport(root))).toMatchObject({ pullRequestUrl: "https://github.com/o/r/pull/1", commitSha: "abc" });
		expect(lines).toStrictEqual(["Not reported: DOCS_SYNC_API_URL and DOCS_SYNC_REPORT_TOKEN are not both set."]);
		expect(fetch).not.toHaveBeenCalled();
	});

	it("sends the report when the API and its token are both set, keeping absent facts null", async () => {
		const { root, lines, fetch, command } = await withSavedReport();

		await expect(command({ DOCS_SYNC_API_URL: "https://api.example", DOCS_SYNC_REPORT_TOKEN: "secret" }).execute(["report"])).resolves.toBe(0);

		expect(fetch.mock.calls.at(0)?.at(0)).toStrictEqual(new URL("https://api.example/api/v1/docs-publishing/sync-runs"));
		expect(JSON.parse(await savedReport(root))).toMatchObject({ pullRequestUrl: null, commitSha: null });
		expect(lines).toStrictEqual(["Reported run run-1."]);
	});

	it("does not send with only the API address set", async () => {
		const { fetch, command } = await withSavedReport();

		await command({ DOCS_SYNC_API_URL: "https://api.example" }).execute(["report"]);

		expect(fetch).not.toHaveBeenCalled();
	});
});

describe("liveSyncCommandDependencies", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("wires the process's streams and environment, the real source factory and engine, the global fetch, UUIDs and the clock", async () => {
		const out = vi.spyOn(process.stdout, "write").mockReturnValue(true);
		const err = vi.spyOn(process.stderr, "write").mockReturnValue(true);
		const globalFetch = vi.fn<HttpFetch>().mockResolvedValue(new Response("ok"));
		vi.stubGlobal("fetch", globalFetch);
		const live = liveSyncCommandDependencies("/repo");

		live.say("hello");
		live.complain("broken");
		await live.fetch("https://api.example/x", { method: "POST" });

		expect(live.repoRoot).toBe("/repo");
		expect(live.environment).toBe(process.env);
		expect(out).toHaveBeenCalledWith("hello\n");
		expect(err).toHaveBeenCalledWith("broken\n");
		expect(globalFetch).toHaveBeenCalledWith("https://api.example/x", { method: "POST" });
		expect(live.createSource).toBe(createSource);
		expect(live.sync).toBe(runSync);
		expect(live.newRunId()).toMatch(/^[0-9a-f-]{36}$/u);
		expect(live.now()).toBeGreaterThan(0);
	});
});
