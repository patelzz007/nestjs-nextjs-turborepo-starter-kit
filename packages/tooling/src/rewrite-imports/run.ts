import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { parseMoves, rewriteRelativeMoves } from "./relative-moves.ts";
import { parseRewrites, rewriteFile, type SpecifierRewrite } from "./rewrite-imports.ts";

/** Folders never walked: installed packages and every kind of build or tool output. */
export const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(["node_modules", "dist", ".next", ".turbo", "coverage", ".expo", "build", ".vitest", "cdk.out"]);

/** The files whose specifiers are rewritten. */
const REWRITTEN_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|json)$/u;

/** The exit codes. */
export const EXIT_OK = 0;
export const EXIT_USAGE = 2;

/** Every rewritable file under `target` (a folder, walked, or a single file). */
export function filesUnder(target: string): string[] {
	if (!statSync(target).isDirectory()) {
		return REWRITTEN_FILE.test(target) ? [target] : [];
	}
	return readdirSync(target, { withFileTypes: true })
		.filter((entry) => !(entry.isDirectory() && SKIPPED_FOLDERS.has(entry.name)))
		.toSorted((left, right) => left.name.localeCompare(right.name))
		.flatMap((entry) => filesUnder(path.join(target, entry.name)));
}

/** `--map from=to` and `--move path=package` arguments (unresolved) and the folders to walk. */
export interface RewriteArguments {
	readonly rewrites: SpecifierRewrite[];
	readonly moves: string[];
	readonly targets: string[];
}

/** The usage line, printed with any argument error. */
export const USAGE = "Usage: pnpm tools rewrite-imports [--map <from>=<to> …] [--move <moved path>=<package> …] <folder or file>…";

/** Splits the command line: the maps, moves and targets, or what is wrong with it. */
export function parseArguments(argv: readonly string[]): RewriteArguments | { readonly error: string } {
	const maps: string[] = [];
	const moves: string[] = [];
	const targets: string[] = [];
	let expecting: "--map" | "--move" | null = null;
	for (const argument of argv) {
		if (expecting === "--map") {
			maps.push(argument);
			expecting = null;
		} else if (expecting === "--move") {
			moves.push(argument);
			expecting = null;
		} else if (argument === "--map" || argument === "--move") {
			expecting = argument;
		} else if (argument !== "--") {
			targets.push(argument);
		}
	}
	if (expecting !== null) {
		return { error: `${expecting} needs a value` };
	}
	if (maps.length + moves.length === 0 || targets.length === 0) {
		return { error: USAGE };
	}
	const parsed = parseRewrites(maps);
	return "error" in parsed ? parsed : { rewrites: parsed.rewrites, moves, targets };
}

/** Writes a line to standard output. */
export function printLine(line: string): void {
	process.stdout.write(`${line}\n`);
}

/** Runs the rewrite under `repoRoot`; returns the exit code. */
export function rewriteImportsIn(repoRoot: string, argv: readonly string[], print: (line: string) => void = printLine): number {
	const parsed = parseArguments(argv);
	if ("error" in parsed) {
		print(parsed.error);
		return EXIT_USAGE;
	}
	const moves = parseMoves(repoRoot, parsed.moves);
	if ("error" in moves) {
		print(moves.error);
		return EXIT_USAGE;
	}
	let files = 0;
	let changes = 0;
	for (const target of parsed.targets) {
		for (const file of filesUnder(path.resolve(repoRoot, target))) {
			const source = readFileSync(file, "utf8");
			const mapped = rewriteFile(file, source, parsed.rewrites);
			const moved = file.endsWith(".json") ? { text: mapped.text, changes: 0 } : rewriteRelativeMoves(file, mapped.text, moves.moves);
			const fileChanges = mapped.changes + moved.changes;
			if (fileChanges > 0) {
				writeFileSync(file, moved.text);
				files += 1;
				changes += fileChanges;
				print(`${path.relative(repoRoot, file)}: ${String(fileChanges)}`);
			}
		}
	}
	print(`Rewrote ${String(changes)} specifier(s) in ${String(files)} file(s).`);
	return EXIT_OK;
}
