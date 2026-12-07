// `--move <old path>=<package>`: the relative imports of code that left the app for a package.
//
// After a `git mv`, a file still in the app names the moved code by a relative path that no longer exists
// (`../../../../platform/application/actor-context`, at every depth). Each relative specifier is resolved against the
// importing file; when it lands on or under a moved path, it becomes the package's name. Code that moved together keeps
// its own relative imports (they resolve inside the package, not to the old path). The rewrite then merges the
// imports it made duplicate (`import { A } from "@kit/core"` twice), so a file names each module once.

import path from "node:path";

import { z } from "zod";

import type { RewriteResult } from "./rewrite-imports.ts";

/** One move: every relative import resolving to `from` (an absolute path, no extension) or under it names `to`. */
export interface RelativeMove {
	readonly from: string;
	readonly to: string;
}

/** A relative specifier in code: `from "./x"`, `import("../x")`, `vi.mock("../x")` and the rest of the code syntax. */
const RELATIVE_SPECIFIER =
	/(?<lead>\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bvi\.(?:mock|doMock|importActual)\s*\(\s*)(?<quote>["'])(?<specifier>\.{1,2}\/[^"'\n]*)\k<quote>/gu;
const RelativeGroupsSchema = z.object({ lead: z.string(), quote: z.string(), specifier: z.string() });

/** A source extension a specifier may spell out; dropped before comparing with a moved path. */
const SOURCE_EXTENSION = /\.(?:ts|tsx|js|mjs|cjs)$/u;

/** The package a relative specifier of `importer` now names, or null when it does not reach a moved path. */
export function movedSpecifier(importer: string, specifier: string, moves: readonly RelativeMove[]): string | null {
	const resolved = path.resolve(path.dirname(importer), specifier).replace(SOURCE_EXTENSION, "");
	const move = moves.find(({ from }) => resolved === from || resolved.startsWith(`${from}${path.sep}`));
	return move?.to ?? null;
}

/** Rewrites the relative specifiers of `importer`'s source that reach a moved path, then merges the imports it duplicated. */
export function rewriteRelativeMoves(importer: string, source: string, moves: readonly RelativeMove[]): RewriteResult {
	let changes = 0;
	const rewritten = source.replaceAll(RELATIVE_SPECIFIER, (whole: string, ...rest: readonly (string | number | Readonly<Record<string, string>>)[]): string => {
		const groups = RelativeGroupsSchema.parse(rest.at(-1));
		const target = movedSpecifier(importer, groups.specifier, moves);
		if (target === null) {
			return whole;
		}
		changes += 1;
		return `${groups.lead}${groups.quote}${target}${groups.quote}`;
	});
	return { text: changes === 0 ? source : mergeDuplicateImports(rewritten), changes };
}

/** A whole `import { … } from "x";` or `import type { … } from "x";` statement (named bindings only). */
const NAMED_IMPORT = /^import (?<kind>type )?\{(?<names>[^}]*)\} from (?<quote>["'])(?<specifier>[^"'\n]+)\k<quote>;\n?/gmu;
const NamedImportGroupsSchema = z.object({ kind: z.string().optional(), names: z.string(), quote: z.string(), specifier: z.string() });

/**
 * Folds every later `import { … } from "x"` into the first one of the same kind (value or `type`) and module, so a file
 * names each module once. Other imports (default, namespace, side effect) are left alone.
 */
export function mergeDuplicateImports(source: string): string {
	/** Every statement, with the family (same kind and module) it belongs to; a family lists its statements in order. */
	const families = new Map<string, NamedImport[]>();
	const statements: NamedImport[] = [];
	for (const match of source.matchAll(NAMED_IMPORT)) {
		const groups = NamedImportGroupsSchema.parse(match.groups);
		const key = groups.specifier;
		const known = families.get(key);
		const family: NamedImport[] = known ?? [];
		if (known === undefined) {
			families.set(key, family);
		}
		const [whole] = match;
		const statement: NamedImport = { index: match.index, length: whole.length, groups, family };
		family.push(statement);
		statements.push(statement);
	}
	let text = "";
	let copiedUpTo = 0;
	for (const statement of statements) {
		const [first] = statement.family;
		if (statement.family.length > 1) {
			text += source.slice(copiedUpTo, statement.index) + (statement === first ? mergedStatement(statement) : "");
			copiedUpTo = statement.index + statement.length;
		}
	}
	return text + source.slice(copiedUpTo);
}

/** One `import { … } from "x"` statement found in a source. */
interface NamedImport {
	readonly index: number;
	readonly length: number;
	readonly groups: z.output<typeof NamedImportGroupsSchema>;
	readonly family: NamedImport[];
}

/** The binding names a statement imports, each written as a type-only binding when the statement is `import type`. */
function bindingsOf(member: NamedImport, typeOnly: boolean): string[] {
	return member.groups.names
		.split(",")
		.map((name: string): string => name.trim())
		.filter((name: string): boolean => name.length > 0)
		.map((name: string): string => (typeOnly && member.groups.kind !== undefined ? `type ${name}` : name));
}

/**
 * The first statement of a family (one module), naming every binding its family imports, each once. Type and value
 * imports of one module become one statement (`import { CLOCK, type Clock } from "x"`); a family of type imports only
 * stays `import type { … }`.
 */
function mergedStatement({ groups, family }: NamedImport): string {
	const allTypes = family.every((member: NamedImport): boolean => member.groups.kind !== undefined);
	const names = new Set(family.flatMap((member: NamedImport): string[] => bindingsOf(member, !allTypes)));
	// A family has a later member, so its first statement is never the source's last line: it always ends its line.
	return `import ${allTypes ? "type " : ""}{ ${[...names].join(", ")} } from ${groups.quote}${groups.specifier}${groups.quote};\n`;
}

/** Parses `--move from=to` arguments against the repository root, or names the first that is not one. */
export function parseMoves(repoRoot: string, moves: readonly string[]): { readonly moves: RelativeMove[] } | { readonly error: string } {
	const parsed: RelativeMove[] = [];
	for (const move of moves) {
		const groups = z.object({ from: z.string(), to: z.string() }).safeParse(/^(?<from>[^=]+)=(?<to>[^=]+)$/u.exec(move)?.groups);
		if (!groups.success) {
			return { error: `--move needs <path>=<package>, got "${move}"` };
		}
		parsed.push({ from: path.resolve(repoRoot, groups.data.from).replace(SOURCE_EXTENSION, ""), to: groups.data.to });
	}
	return { moves: parsed };
}
