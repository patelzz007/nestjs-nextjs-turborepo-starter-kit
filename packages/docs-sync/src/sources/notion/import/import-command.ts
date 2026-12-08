// ============================================
// import-command.ts — the one-time Notion setup and import (ADR 084)
// ============================================
// Both need NOTION_WRITE_TOKEN: revoke it straight after.
//
//   setup --parent <page id>   creates the four databases (Docs Published with its folder tree), lays the page out,
//                              and prints their data source ids
//   layout [--replace]         lays out the page the databases are on: guidance, the folder tree, recent edits, the
//                              blog. --replace first trashes what is there
//   import [--only <slug>]...  imports the repository's pages; run it again to resume
//   import --fresh [...]       first moves every page in both Published databases to Notion's trash (restorable for
//                              30 days), then imports from scratch
//   drop                       only that first step: empties both Published databases (to the trash) and clears
//                              the saved progress; imports nothing
//   publish [--dry-run] [--force]
//                              the Git → Notion mirror (`pnpm docs:sync`, ADR 104): creates, updates and trashes
//                              Notion pages to match the repository, and records what it wrote in
//                              docs/notion-sync/manifest.json. A page edited in Notion since it was last mirrored is
//                              refused unless --force; --dry-run only reports the plan
//
// --fresh is a flag, never the default: once writers work in Notion, those databases hold their pages, and an import
// that always emptied them would delete that work. Reads the repository, never changes it. Progress and the review
// list go to .artifacts/docs-sync/.
//
// Design: a command object over injected collaborators (Dependency Inversion), as sync-command.ts is. `cli.ts` only
// builds the live ones, so every subcommand is tested without a Notion workspace or the real repository.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { parseJson } from "@workspace/docs-content/json";
import { MANIFEST_PATH as PULL_MANIFEST_PATH, ManifestSchema as PullManifestSchema } from "@workspace/docs-content/manifest";
import { CaughtValueSchema, caughtValueError } from "@workspace/shared";
import { z } from "zod";

import { setVariables } from "../../../cli-environment.ts";
import { LIVE_NOTION_ENVIRONMENT, NotionClient } from "../notion-client.ts";
import { clearImportTargets, EMPTY_IMPORT_STATE, importRepoDocs, ImportStateSchema, type ImportRepository, type ImportState, type ImportTargets } from "./import-repo-docs.ts";
import {
	EMPTY_MIRROR_MANIFEST,
	MIRROR_MANIFEST_PATH,
	MirrorManifestSchema,
	mirrorRepoDocs,
	sortedManifest,
	type MirrorAction,
	type MirrorManifest,
	type PulledPage,
} from "./mirror-repo-docs.ts";
import { applyHomeLayout, HomePageNotEmptyError } from "./notion-home.ts";
import { NotionWriter } from "./notion-writer.ts";

/** Where the import keeps its progress and its review list, from the repository root. */
const ARTIFACTS_PATH = ".artifacts/docs-sync";
/** Node's error for a file that does not exist: the only reason saved progress may be treated as empty. */
const MissingFileErrorSchema = z.object({ code: z.literal("ENOENT") });

/**
 * The saved import progress exists but cannot be read. Starting from nothing instead would create every page already
 * imported a second time, so the import stops.
 *
 * **How to use:** thrown by the import; fix or remove the file, or run `import --fresh`.
 * **Where to use:** the import CLI.
 * **Design:** fail safe — an unreadable progress file is never mistaken for a first run.
 */
export class UnreadableImportStateError extends Error {
	/**
	 * @param file the progress file
	 * @param cause why it could not be read
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message names the file and both ways out.
	 */
	public constructor(file: string, cause: Error) {
		super(`The saved import progress in ${file} cannot be read (${cause.message}). Fix or remove the file, or run the import with --fresh.`, { cause });
		this.name = "UnreadableImportStateError";
	}
}

/**
 * A state file the mirror needs exists but cannot be read. Treating it as empty would match pages by address only and
 * could create pages twice or overwrite unchecked ones, so the mirror stops.
 *
 * **How to use:** thrown by `publish`; fix the file (it is committed, so `git restore` it).
 * **Where to use:** the import CLI.
 * **Design:** fail safe, as {@link UnreadableImportStateError} is.
 */
export class UnreadableMirrorStateError extends Error {
	/**
	 * @param file the state file
	 * @param cause why it could not be read
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message names the file and the way out.
	 */
	public constructor(file: string, cause: Error) {
		super(`${file} cannot be read (${cause.message}). Fix it or restore it from Git before mirroring.`, { cause });
		this.name = "UnreadableMirrorStateError";
	}
}

/** The order the publish summary lists its counts in. */
const MIRROR_ACTIONS: readonly MirrorAction[] = ["create", "update", "unchanged", "trash", "refuse"];

/** Folders below `docs/` that are not pages to write in a tool: notes, generated files, sync state. */
const SKIPPED_FOLDERS: readonly string[] = ["docs/history/", "docs/generated/", "docs/sync/"];

const WriteEnvironmentSchema = z.object({ NOTION_WRITE_TOKEN: z.string().min(1) });
const ImportEnvironmentSchema = WriteEnvironmentSchema.extend({ NOTION_DOCS_DATA_SOURCE_ID: z.string().min(1), NOTION_BLOG_DATA_SOURCE_ID: z.string().min(1) });

/** What the import command works with: the repository, the environment, the output and the Notion steps. */
export interface ImportCommandDependencies {
	/** The repository root: pages are read below its `docs/`, progress is kept in its `.artifacts/`. */
	readonly repoRoot: string;
	/** The process environment, as `.env` filled it (empty lines count as not set). */
	readonly environment: Readonly<Record<string, string | undefined>>;
	/** Writes one line of output. */
	readonly say: (line: string) => void;
	/** The write integration a token opens. */
	readonly writerFor: (token: string) => NotionWriter;
	readonly importDocs: typeof importRepoDocs;
	readonly clearTargets: typeof clearImportTargets;
	readonly layOut: typeof applyHomeLayout;
	readonly mirrorDocs: typeof mirrorRepoDocs;
}

/**
 * The repository's Markdown pages, as the import reads them: every `.md` below `docs/` except notes, generated files
 * and sync state, sorted, with `/` separators on every platform.
 *
 * **How to use:** `importRepoDocs(writer, repoDocsRepository(root), targets, state, options)`.
 * **Where to use:** the import command; tests point it at a temporary folder.
 * **Design:** an adapter of the file system to the `ImportRepository` port (Dependency Inversion).
 */
export function repoDocsRepository(repoRoot: string): ImportRepository {
	return {
		listMarkdown: async (): Promise<readonly string[]> => {
			const names = await readdir(path.join(repoRoot, "docs"), { recursive: true });
			return names
				.map((name) => `docs/${name.replaceAll("\\", "/")}`)
				.filter((file) => file.endsWith(".md") && !SKIPPED_FOLDERS.some((folder) => file.startsWith(folder)))
				.sort();
		},
		read: (file: string): Promise<string> => readFile(path.join(repoRoot, file), "utf8"),
		readBytes: async (file: string): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await readFile(path.join(repoRoot, file))),
	};
}

/**
 * The `docs:import` / `docs:notion:*` command: setup, layout, import and drop.
 *
 * **How to use:** `await new ImportCommand(liveImportCommandDependencies(root)).execute(argv)`.
 * **Where to use:** only the import entry (`cli.ts`) and its tests.
 * **Design:** Command pattern with constructor injection (Dependency Inversion); one private method per subcommand
 * (Single Responsibility), dispatched through a table so a new subcommand is one entry (Open/Closed).
 */
export class ImportCommand {
	private readonly _dependencies: ImportCommandDependencies;
	private readonly _environment: Readonly<Record<string, string>>;
	private readonly _repository: ImportRepository;
	private readonly _artifacts: string;
	private readonly _stateFile: string;
	private readonly _reviewFile: string;

	/**
	 * @param dependencies the Notion writer factory, import steps, I/O and repository root
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** constructor injection (DIP); paths and environment resolved once, here.
	 */
	public constructor(dependencies: ImportCommandDependencies) {
		this._dependencies = dependencies;
		this._environment = setVariables(dependencies.environment);
		this._repository = repoDocsRepository(dependencies.repoRoot);
		this._artifacts = path.join(dependencies.repoRoot, ARTIFACTS_PATH);
		this._stateFile = path.join(this._artifacts, "import-state.json");
		this._reviewFile = path.join(this._artifacts, "import-review.md");
	}

	/**
	 * Runs the subcommand `argv` names; anything else (or nothing) is an import with those arguments.
	 *
	 * **How to use:** `await command.execute(process.argv.slice(2))`.
	 * **Where to use:** the CLI entry.
	 * **Design:** a dispatch table over the subcommands (Open/Closed).
	 */
	public async execute(argv: readonly string[]): Promise<void> {
		const [command = "", ...rest] = argv;
		const subcommands: Readonly<Record<string, (args: readonly string[]) => Promise<void>>> = {
			setup: (args) => this.setup(args),
			layout: (args) => this.layout(args),
			drop: (args) => this.drop(args),
			import: (args) => this.runImport(args),
			publish: (args) => this.publish(args),
		};
		const chosen = subcommands[command];
		await (chosen === undefined ? this.runImport([command, ...rest].filter((word) => word.length > 0)) : chosen(rest));
	}

	/**
	 * The `setup` subcommand: creates the databases, prints their ids and lays the page out when it is empty.
	 *
	 * **Design:** Single Responsibility — one subcommand.
	 */
	private async setup(args: readonly string[]): Promise<void> {
		const { values } = parseArgs({ args: [...args], options: { parent: { type: "string" } }, strict: true });
		if (values.parent === undefined) {
			throw new Error("Give the page to create the databases under: --parent <page id>");
		}
		const { NOTION_WRITE_TOKEN: token } = WriteEnvironmentSchema.parse(this._environment);
		const { say } = this._dependencies;
		const writer = this._dependencies.writerFor(token);
		const databases = await writer.createDatabases(values.parent);
		say("Created the four databases. Share the two Published ones with the read-only integration, then set:");
		say(`NOTION_DOCS_DATA_SOURCE_ID=${databases.docsPublished}`);
		say(`NOTION_BLOG_DATA_SOURCE_ID=${databases.blogPublished}`);
		say(`Drafts (never shared with the integration): docs ${databases.docsDrafts}, blog ${databases.blogDrafts}`);
		try {
			await this._dependencies.layOut(writer, { docs: databases.docsPublished, blog: databases.blogPublished }, { replace: false, say, repository: this._repository });
		} catch (error) {
			if (!(error instanceof HomePageNotEmptyError)) {
				throw error;
			}
			say(`The page was not laid out: ${error.message} (pnpm docs:notion:layout --replace)`);
		}
	}

	/**
	 * The `layout` subcommand: lays out the existing page, replacing what is there only when asked.
	 *
	 * **Design:** Single Responsibility — one subcommand.
	 */
	private async layout(args: readonly string[]): Promise<void> {
		const { values } = parseArgs({ args: [...args], options: { replace: { type: "boolean" } }, strict: true });
		const { writer, targets } = this.importTargets();
		await this._dependencies.layOut(writer, targets, { replace: values.replace === true, say: this._dependencies.say, repository: this._repository });
	}

	/**
	 * The `drop` subcommand: empties both Published databases (to Notion's trash) and the saved progress.
	 *
	 * **Design:** Single Responsibility — one subcommand.
	 */
	private async drop(args: readonly string[]): Promise<void> {
		parseArgs({ args: [...args], options: {}, strict: true });
		const { writer, targets } = this.importTargets();
		await this._dependencies.clearTargets(writer, targets, { saveState: (state) => this.saveState(state), say: this._dependencies.say });
		this._dependencies.say("Both Published databases are empty. `pnpm docs:import` starts from scratch.");
	}

	/**
	 * The `import` subcommand: resumes (or, with --fresh, restarts) the import and writes the review list.
	 *
	 * **Design:** Single Responsibility — one subcommand.
	 */
	private async runImport(args: readonly string[]): Promise<void> {
		const { values } = parseArgs({ args: [...args], options: { only: { type: "string", multiple: true }, fresh: { type: "boolean" } }, strict: true });
		const { writer, targets } = this.importTargets();
		const saveState = (state: ImportState): Promise<void> => this.saveState(state);
		const { say } = this._dependencies;
		await mkdir(this._artifacts, { recursive: true });
		const start = values.fresh === true ? await this._dependencies.clearTargets(writer, targets, { saveState, say }) : await this.loadState();
		const outcome = await this._dependencies.importDocs(writer, this._repository, targets, start, { only: values.only ?? [], saveState, say });
		await writeFile(this._reviewFile, `# Import review\n\n${outcome.reviews.map((review) => `- ${review}`).join("\n")}\n`);
		say(
			`Created ${String(outcome.created)}, filled ${String(outcome.filled)}, skipped ${String(outcome.skipped.length)}. To check by hand: ${String(outcome.reviews.length)} (${this._reviewFile}).`,
		);
	}

	/**
	 * The `publish` subcommand: mirrors the repository to Notion (or, with --dry-run, only reports what it would do)
	 * and writes the review list.
	 *
	 * **Design:** Single Responsibility — one subcommand; state read and written here, the work done by the mirror.
	 */
	private async publish(args: readonly string[]): Promise<void> {
		const { values } = parseArgs({ args: [...args], options: { "dry-run": { type: "boolean" }, force: { type: "boolean" } }, strict: true });
		const { writer, targets } = this.importTargets();
		const { say } = this._dependencies;
		const dryRun = values["dry-run"] === true;
		const manifestFile = path.join(this._dependencies.repoRoot, MIRROR_MANIFEST_PATH);
		const manifestText = await this.readOptional(manifestFile);
		const manifest = manifestText === null ? EMPTY_MIRROR_MANIFEST : this.parseState(manifestFile, () => MirrorManifestSchema.parse(parseJson(manifestText)));
		const outcome = await this._dependencies.mirrorDocs(writer, this._repository, targets, manifest, {
			dryRun,
			force: values.force === true,
			pulled: await this.pulledPages(),
			saveManifest: async (next: MirrorManifest): Promise<void> => {
				await mkdir(path.dirname(manifestFile), { recursive: true });
				await writeFile(manifestFile, `${JSON.stringify(sortedManifest(next), null, "\t")}\n`);
			},
			say,
		});
		await mkdir(this._artifacts, { recursive: true });
		await writeFile(path.join(this._artifacts, "mirror-review.md"), `# Mirror review\n\n${outcome.reviews.map((review) => `- ${review}`).join("\n")}\n`);
		const counts = MIRROR_ACTIONS.map((action) => `${action} ${String(outcome.steps.filter((planned) => planned.action === action).length)}`);
		say(
			`${dryRun ? "Dry run (nothing written): would " : ""}${counts.join(", ")}; skipped ${String(outcome.skipped.length)}; to check by hand: ${String(outcome.reviews.length)}.`,
		);
	}

	/**
	 * The pages the Notion → Git pull wrote, by file: their Notion page and when Notion last changed them at that pull.
	 *
	 * **Design:** a missing pull manifest means no pulled pages; an unreadable one stops the mirror (fail safe).
	 */
	private async pulledPages(): Promise<ReadonlyMap<string, PulledPage>> {
		const file = path.join(this._dependencies.repoRoot, PULL_MANIFEST_PATH);
		const text = await this.readOptional(file);
		if (text === null) {
			return new Map();
		}
		const pulled = this.parseState(file, () => PullManifestSchema.parse(parseJson(text)));
		return new Map(pulled.entries.map((entry): [string, PulledPage] => [entry.filePath, { pageId: entry.sourceId, editedAt: entry.editedAt }]));
	}

	/**
	 * A file's text, or null when it does not exist.
	 *
	 * **Design:** only "does not exist" counts as empty; any other read error is thrown.
	 */
	private async readOptional(file: string): Promise<string | null> {
		try {
			return await readFile(file, "utf8");
		} catch (error) {
			if (MissingFileErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * Parses a mirror state file, naming the file when it cannot be parsed.
	 *
	 * **Design:** fail safe — wraps any parse failure in {@link UnreadableMirrorStateError}.
	 */
	private parseState<TState>(file: string, parse: () => TState): TState {
		try {
			return parse();
		} catch (error) {
			throw new UnreadableMirrorStateError(file, caughtValueError(CaughtValueSchema.safeParse(error).data));
		}
	}

	/**
	 * The write integration and the two Published databases every subcommand but setup needs.
	 *
	 * **Design:** environment validated with Zod at the point of use.
	 */
	private importTargets(): { readonly writer: NotionWriter; readonly targets: ImportTargets } {
		const { NOTION_WRITE_TOKEN: token, NOTION_DOCS_DATA_SOURCE_ID: docs, NOTION_BLOG_DATA_SOURCE_ID: blog } = ImportEnvironmentSchema.parse(this._environment);
		return { writer: this._dependencies.writerFor(token), targets: { docs, blog } };
	}

	/**
	 * The saved progress; empty only when there is no file yet (a first run). A file that exists but cannot be read
	 * or parsed throws {@link UnreadableImportStateError}.
	 *
	 * **Design:** fail safe — treating a corrupt file as a first run would duplicate every imported page.
	 */
	private async loadState(): Promise<ImportState> {
		let text: string;
		try {
			text = await readFile(this._stateFile, "utf8");
		} catch (error) {
			if (MissingFileErrorSchema.safeParse(error).success) {
				return EMPTY_IMPORT_STATE;
			}
			throw error;
		}
		try {
			return ImportStateSchema.parse(parseJson(text));
		} catch (error) {
			throw new UnreadableImportStateError(this._stateFile, caughtValueError(CaughtValueSchema.safeParse(error).data));
		}
	}

	/**
	 * Writes the progress file as tab-indented JSON.
	 *
	 * **Design:** the one writer of the progress file (Single Responsibility).
	 */
	private async saveState(state: ImportState): Promise<void> {
		await mkdir(this._artifacts, { recursive: true });
		await writeFile(this._stateFile, `${JSON.stringify(state, null, "\t")}\n`);
	}
}

/**
 * The real collaborators: the process's environment and output, a live Notion write integration per token, and the
 * import, clearing and layout steps.
 *
 * **How to use:** `new ImportCommand(liveImportCommandDependencies(REPO_ROOT))`.
 * **Where to use:** only the import entry; tests pass their own.
 * **Design:** the composition root of the command (Dependency Inversion: the only place the live adapters are named).
 */
export function liveImportCommandDependencies(repoRoot: string): ImportCommandDependencies {
	return {
		repoRoot,
		environment: process.env,
		say: (line: string): void => {
			process.stdout.write(`${line}\n`);
		},
		writerFor: (token: string): NotionWriter => new NotionWriter(new NotionClient(token, LIVE_NOTION_ENVIRONMENT)),
		importDocs: importRepoDocs,
		clearTargets: clearImportTargets,
		layOut: applyHomeLayout,
		mirrorDocs: mirrorRepoDocs,
	};
}
