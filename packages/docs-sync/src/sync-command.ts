// ============================================
// sync-command.ts — what `pnpm docs:pull` does: the optional Notion → Git sync (ADR 084)
// ============================================
//   run     --trigger MANUAL|SCHEDULE|WEBHOOK|NIGHTLY [--full] [--adopt]
//   report  [--pull-request-url <url>] [--commit <sha>]
//
// `run` writes the outcome to `.artifacts/docs-sync/report.json` and ends with 1 only when the run was BLOCKED or
// FAILED: a run that held a page back still published the others. Secrets come from the environment and are never
// printed (`packages/docs-sync/.env.example` lists them).
//
// Design: a command object over injected collaborators (Dependency Inversion). `cli.ts` only builds the live ones
// (`liveSyncCommandDependencies`) and sets the exit code, so every decision here is tested without a network, a
// Notion workspace or the real repository.

import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import type { DocsSourceKind } from "@workspace/docs-content/document";
import { parseJson } from "@workspace/docs-content/json";
import { DocsSourceKindSchema, DocsSyncRunReportSchema, DocsSyncTriggerSchema, type DocsSyncRunReport } from "@workspace/shared";
import { z } from "zod";

import { setVariables } from "./cli-environment.ts";
import { FileContentStore, type ContentStore } from "./content-store.ts";
import type { HttpFetch } from "./locked-download.ts";
import { sendRunReport, withPublicationFacts } from "./run-report.ts";
import { runSync, type SyncOptions, type SyncOutcome } from "./run-sync.ts";
import type { DocsSource } from "./source.ts";
import { createSource, SourceConfigurationError } from "./sources/create-source.ts";

/** Where `run` leaves its report for `report` (and the workflow) to pick up, from the repository root. */
const REPORT_PATH = ".artifacts/docs-sync/report.json";
/** The exit code of a run that published nothing it should have, or of a source that is not configured. */
export const SYNC_FAILED_EXIT_CODE = 1;
const SUCCESS_EXIT_CODE = 0;

const CliEnvironmentSchema = z.object({
	DOCS_SOURCE: DocsSourceKindSchema.default("NOTION"),
	DOCS_DEFAULT_AUTHOR: z.string().min(1).default("Platform Team"),
	DOCS_SYNC_API_URL: z.url().optional(),
	DOCS_SYNC_REPORT_TOKEN: z.string().min(1).optional(),
});

/** What the sync command works with: the repository, the environment, the output and the engine. */
export interface SyncCommandDependencies {
	/** The repository root: the content store writes under it and the report lives in its `.artifacts/`. */
	readonly repoRoot: string;
	/** The process environment, as `.env` filled it (empty lines count as not set). */
	readonly environment: Readonly<Record<string, string | undefined>>;
	/** Writes one line of normal output. */
	readonly say: (line: string) => void;
	/** Writes one line of error output. */
	readonly complain: (line: string) => void;
	readonly createSource: (kind: DocsSourceKind, environment: Readonly<Record<string, string>>) => DocsSource;
	readonly sync: (source: DocsSource, store: ContentStore, options: SyncOptions) => Promise<SyncOutcome>;
	readonly fetch: HttpFetch;
	readonly newRunId: () => string;
	readonly now: () => number;
}

/**
 * The `docs:sync` command: one sync run, or the report of the last one to the platform.
 *
 * **How to use:** `process.exitCode = await new SyncCommand(liveSyncCommandDependencies(root)).execute(argv)`.
 * **Where to use:** only the `docs:sync` entry (`cli.ts`) and its tests.
 * **Design:** Command pattern with constructor injection (Dependency Inversion); each subcommand is one private
 * method (Single Responsibility), and the exit code is the only thing it hands back.
 */
export class SyncCommand {
	private readonly _dependencies: SyncCommandDependencies;
	private readonly _environment: Readonly<Record<string, string>>;
	private readonly _reportFile: string;

	/**
	 * @param dependencies the clock, I/O and sync engine the command uses
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** constructor injection (DIP); the environment is filtered once, here.
	 */
	public constructor(dependencies: SyncCommandDependencies) {
		this._dependencies = dependencies;
		this._environment = setVariables(dependencies.environment);
		this._reportFile = path.join(dependencies.repoRoot, REPORT_PATH);
	}

	/**
	 * Runs the subcommand `argv` names (`run` when it names none) and answers the exit code. A source that is not
	 * configured is explained, never thrown; anything else is a bug and is thrown.
	 *
	 * **How to use:** `await command.execute(process.argv.slice(2))`.
	 * **Where to use:** the CLI entry.
	 * **Design:** a dispatcher over the subcommands; the one expected failure is turned into a message here, once.
	 */
	public async execute(argv: readonly string[]): Promise<number> {
		const [command = "run", ...rest] = argv;
		try {
			return await (command === "report" ? this.report(rest) : this.run(command === "run" ? rest : [command, ...rest]));
		} catch (error) {
			if (!(error instanceof SourceConfigurationError)) {
				throw error;
			}
			this._dependencies.complain(`${error.message}\nCopy packages/docs-sync/.env.example to packages/docs-sync/.env and fill it in.`);
			return SYNC_FAILED_EXIT_CODE;
		}
	}

	/**
	 * The `run` subcommand: one sync run, saved and summarised; exit code 1 when blocked or failed.
	 *
	 * **Design:** Single Responsibility — the `run` subcommand only.
	 */
	private async run(args: readonly string[]): Promise<number> {
		const { values } = parseArgs({ args: [...args], options: { trigger: { type: "string" }, full: { type: "boolean" }, adopt: { type: "boolean" } }, strict: true });
		const trigger = DocsSyncTriggerSchema.parse(values.trigger ?? "MANUAL");
		const environment = CliEnvironmentSchema.parse(this._environment);
		const { report, warnings } = await this._dependencies.sync(
			this._dependencies.createSource(environment.DOCS_SOURCE, this._environment),
			new FileContentStore(this._dependencies.repoRoot),
			{
				runId: this._dependencies.newRunId(),
				trigger,
				full: values.full === true || trigger === "NIGHTLY",
				adopt: values.adopt === true,
				defaultAuthor: environment.DOCS_DEFAULT_AUTHOR,
				now: this._dependencies.now,
			},
		);
		await this.saveReport(report);
		this.printSummary(report, warnings);
		return report.status === "BLOCKED" || report.status === "FAILED" ? SYNC_FAILED_EXIT_CODE : SUCCESS_EXIT_CODE;
	}

	/**
	 * The `report` subcommand: completes the saved report and sends it when the API is configured.
	 *
	 * **Design:** Single Responsibility — the `report` subcommand only.
	 */
	private async report(args: readonly string[]): Promise<number> {
		const { values } = parseArgs({ args: [...args], options: { "pull-request-url": { type: "string" }, commit: { type: "string" } }, strict: true });
		const saved = DocsSyncRunReportSchema.parse(parseJson(await readFile(this._reportFile, "utf8")));
		const complete = withPublicationFacts(saved, { pullRequestUrl: values["pull-request-url"] ?? null, commitSha: values.commit ?? null });
		await this.saveReport(complete);
		const { DOCS_SYNC_API_URL: apiUrl, DOCS_SYNC_REPORT_TOKEN: token } = CliEnvironmentSchema.parse(this._environment);
		if (apiUrl === undefined || token === undefined) {
			this._dependencies.say("Not reported: DOCS_SYNC_API_URL and DOCS_SYNC_REPORT_TOKEN are not both set.");
			return SUCCESS_EXIT_CODE;
		}
		await sendRunReport(complete, { apiUrl, token, fetch: this._dependencies.fetch });
		this._dependencies.say(`Reported run ${complete.runId}.`);
		return SUCCESS_EXIT_CODE;
	}

	/**
	 * Writes the run report as tab-indented JSON.
	 *
	 * **Design:** the one writer of the report file (Single Responsibility).
	 */
	private async saveReport(report: DocsSyncRunReport): Promise<void> {
		await mkdir(path.dirname(this._reportFile), { recursive: true });
		await writeFile(this._reportFile, `${JSON.stringify(report, null, "\t")}\n`);
	}

	/**
	 * Prints the human summary of a run: counts, error, held-back pages with their issues, warnings.
	 *
	 * **Design:** separate from the saved machine report (Single Responsibility).
	 */
	private printSummary(report: DocsSyncRunReport, warnings: readonly string[]): void {
		const { say } = this._dependencies;
		say(`Docs sync ${report.runId}: ${report.status}`);
		say(
			`  written ${String(report.pagesProcessed)}, unchanged ${String(report.pagesUnchanged)}, removed ${String(report.pagesRemoved)}, held back ${String(report.pagesHeldBack)}`,
		);
		if (report.errorSummary !== null) {
			say(`  ${report.errorSummary}`);
		}
		for (const page of report.heldBack) {
			say(`  Held back: ${page.title}`);
			for (const issue of page.issues) {
				say(`    ${issue.reason} ${issue.fix}`);
			}
		}
		for (const warning of warnings) {
			say(`  Warning: ${warning}`);
		}
	}
}

/**
 * The real collaborators: the process's environment and output streams, the source factory, the sync engine, the
 * global `fetch`, a random UUID per run and the wall clock.
 *
 * **How to use:** `new SyncCommand(liveSyncCommandDependencies(REPO_ROOT))`.
 * **Where to use:** only the `docs:sync` entry; tests pass their own.
 * **Design:** the composition root of the command (Dependency Inversion: the only place the live adapters are named).
 */
export function liveSyncCommandDependencies(repoRoot: string): SyncCommandDependencies {
	return {
		repoRoot,
		environment: process.env,
		say: (line: string): void => {
			process.stdout.write(`${line}\n`);
		},
		complain: (line: string): void => {
			process.stderr.write(`${line}\n`);
		},
		createSource,
		sync: runSync,
		fetch: (url, init): Promise<Response> => globalThis.fetch(url, init),
		newRunId: randomUUID,
		now: (): number => Date.now(),
	};
}
