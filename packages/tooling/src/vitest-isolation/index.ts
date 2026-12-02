// Which test files need a module registry of their own, and which can share one per worker. A workspace's Vitest
// config runs the two groups as two projects (`isolatedAndSharedProjects`).
//
// Isolated, every test file re-imports every module it reaches. In the API's unit suite that was 63% of the time
// (2026-11-22: 60 s, against 24 s with the modules shared per worker). The jsdom suites (packages/ui, apps/admin) do
// not use it: half their files mock modules, so sharing saved only about 6 s each, and a shared jsdom document lets
// one file's leftover DOM fail the next. Sharing is safe for a file that leaves nothing behind in a module or a global. A file that replaces a module
// (`vi.mock`), stubs an env var or a global, fakes the clock, or writes to a global object or a built-in prototype
// keeps its own registry, as before, and so does a file that imports a local module (a test helper, a fixture) that
// does any of that. The split is read from the files' source when the config loads, so a new test file still needs no
// list edit.

import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

/** What in a source file makes the test that loads it need its own modules, and why. */
export interface IsolationMarker {
	readonly pattern: RegExp;
	readonly reason: string;
}

/** The global objects a test may change for the files after it. */
const GLOBAL_OBJECTS = "globalThis|global|window|self|document|navigator|location|history|localStorage|sessionStorage|process|console|Date|Math|Intl|performance|crypto";

/** A built-in's prototype (`Element.prototype`, `HTMLElement.prototype`): shared by every file in the worker. */
const PROTOTYPE = "[A-Z][\\w$]*\\.prototype";

export const ISOLATION_MARKERS: readonly IsolationMarker[] = [
	{ pattern: /\bvi\.(?:mock|doMock|unmock|doUnmock|resetModules|importMock)\(/u, reason: "replaces a module, which another file in the worker may already have loaded" },
	{ pattern: /\bvi\.(?:stubEnv|stubGlobal)\(/u, reason: "stubs an env var or a global" },
	{ pattern: /\bvi\.(?:useFakeTimers|setSystemTime)\(/u, reason: "fakes the clock" },
	{ pattern: /\bprocess\.env(?:\.[A-Za-z_]\w*|\[[^\]]+\])\s*=(?!=)|\bdelete\s+process\.env\b/u, reason: "writes to process.env" },
	{
		// `(?<![\w$.])`: the global itself (`window.x = …`), not a property of something else named like it (`state.window.x = …`).
		pattern: new RegExp(
			`(?<![\\w$.])(?:${GLOBAL_OBJECTS})\\.[A-Za-z_$][\\w$]*\\s*=(?!=)|\\bObject\\.(?:defineProperty|defineProperties|assign)\\(\\s*(?:${GLOBAL_OBJECTS})\\b`,
			"u",
		),
		reason: "writes to a global object",
	},
	{ pattern: new RegExp(`\\bvi\\.spyOn\\(\\s*(?:${GLOBAL_OBJECTS})\\b`, "u"), reason: "spies on a global object" },
	{
		pattern: new RegExp(
			`(?<![\\w$.])${PROTOTYPE}\\.[A-Za-z_$][\\w$]*\\s*=(?!=)|\\bObject\\.(?:defineProperty|defineProperties|assign)\\(\\s*${PROTOTYPE}\\b|\\bvi\\.spyOn\\(\\s*${PROTOTYPE}\\b`,
			"u",
		),
		reason: "changes a built-in prototype",
	},
];

/** The reasons `source` itself needs its own modules; none means it can share them. */
export function isolationReasons(source: string): string[] {
	return ISOLATION_MARKERS.filter((marker: IsolationMarker): boolean => marker.pattern.test(source)).map((marker: IsolationMarker): string => marker.reason);
}

/** An import specifier prefix and the folder it stands for (`@/` → the app's root, `@workspace/ui/` → packages/ui/src). */
export interface ImportAlias {
	readonly prefix: string;
	readonly directory: string;
}

const PackageNameSchema = z.object({ name: z.string().min(1) });

/**
 * One alias per workspace package under `repoRoot`/packages: `@workspace/<name>/…` → its `src/` folder, where every
 * package's subpath exports point in development (their `development` condition, or the plain `./src/…` maps).
 */
export function workspacePackageAliases(repoRoot: string): ImportAlias[] {
	return globSync("packages/*/package.json", { cwd: repoRoot })
		.toSorted()
		.map((manifest: string): ImportAlias => {
			const { name } = PackageNameSchema.parse(JSON.parse(readFileSync(path.join(repoRoot, manifest), "utf8")));
			return { prefix: `${name}/`, directory: path.join(repoRoot, path.dirname(manifest), "src") };
		});
}

/** Every module specifier a source imports or re-exports (static and dynamic imports, `export … from`). */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](?<specifier>[^"']+)["']/gu;

/** The extensions a specifier without one may stand for, in the order TypeScript tries them. */
const SOURCE_FILES: readonly string[] = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/** The file `specifier` (imported by `from`) resolves to, when it is local (relative or aliased) and exists. */
export function resolveLocalImport(specifier: string, from: string, aliases: readonly ImportAlias[]): string | undefined {
	const alias = aliases.find(({ prefix }: ImportAlias): boolean => specifier.startsWith(prefix));
	const base = specifier.startsWith(".")
		? path.resolve(path.dirname(from), specifier)
		: alias === undefined
			? undefined
			: path.join(alias.directory, specifier.slice(alias.prefix.length));
	if (base === undefined) {
		return undefined;
	}
	const stem = base.replace(/\.js$/u, "");
	return SOURCE_FILES.map((suffix: string): string => `${stem}${suffix}`).find((candidate: string): boolean => existsSync(candidate) && statSync(candidate).isFile());
}

/** Reads source files and answers why each (with the local modules it imports, transitively) needs isolation. */
class IsolationScanner {
	private readonly _reasonsByFile = new Map<string, readonly string[]>();
	private readonly _aliases: readonly ImportAlias[];

	// A plain field, not a parameter property: the Vitest configs load this file through Node's type stripping.
	public constructor(aliases: readonly ImportAlias[]) {
		this._aliases = aliases;
	}

	/** The reasons `file` or a local module it imports needs its own modules. */
	public reasonsFor(file: string): readonly string[] {
		const known = this._reasonsByFile.get(file);
		if (known !== undefined) {
			return known;
		}
		// Seen before its reasons are known (an import cycle): it adds nothing a second time.
		this._reasonsByFile.set(file, []);
		const source = readFileSync(file, "utf8");
		const imported = [...source.matchAll(SPECIFIER)]
			// The pattern always captures the specifier; the filter only narrows the optional group.
			.flatMap((match: RegExpExecArray): string[] => [match.groups?.specifier].filter((specifier): specifier is string => specifier !== undefined))
			.flatMap((specifier: string): string[] => {
				const resolved = resolveLocalImport(specifier, file, this._aliases);
				return resolved === undefined || resolved.includes(`${path.sep}node_modules${path.sep}`) ? [] : [...this.reasonsFor(resolved)];
			});
		const reasons = [...new Set([...isolationReasons(source), ...imported])];
		this._reasonsByFile.set(file, reasons);
		return reasons;
	}
}

/** A workspace's test files, split by whether each needs its own modules; paths relative to the root, sorted. */
export interface TestFileGroups {
	readonly isolated: readonly string[];
	readonly shared: readonly string[];
}

/** Folders no test file is ever read from. */
const NEVER_SEARCHED: readonly string[] = ["**/node_modules/**", "**/.next/**", "**/dist/**", "**/coverage/**"];

/** The test files under `root` matching `include` (globs, relative to `root`), grouped. */
export function groupTestFiles(root: string, include: readonly string[], aliases: readonly ImportAlias[] = []): TestFileGroups {
	const files = [...new Set(include.flatMap((pattern: string): string[] => globSync(pattern, { cwd: root, exclude: [...NEVER_SEARCHED] })))].toSorted();
	const scanner = new IsolationScanner(aliases);
	const isolated = files.filter((file: string): boolean => scanner.reasonsFor(path.join(root, file)).length > 0);
	const isolatedSet = new Set(isolated);
	return { isolated, shared: files.filter((file: string): boolean => !isolatedSet.has(file)) };
}

/** A Vitest project that takes the workspace config and narrows it to some of its test files. */
export interface TestFileProject {
	readonly extends: true;
	readonly test: { readonly name: string; readonly include: string[]; readonly isolate: boolean };
}

/**
 * The workspace's two projects: `isolated` (each file its own modules) and `shared` (modules shared per worker).
 * A group with no files is left out, since Vitest refuses a project that matches nothing. The workspace config must
 * not set `include` itself: Vitest merges arrays, so a root `include` would run every file in both projects.
 */
export function isolatedAndSharedProjects(root: string, include: readonly string[], aliases: readonly ImportAlias[] = []): TestFileProject[] {
	const groups = groupTestFiles(root, include, aliases);
	const projects: TestFileProject[] = [
		{ extends: true, test: { name: "isolated", include: [...groups.isolated], isolate: true } },
		{ extends: true, test: { name: "shared", include: [...groups.shared], isolate: false } },
	];
	return projects.filter((project: TestFileProject): boolean => project.test.include.length > 0);
}
