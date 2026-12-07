// `pnpm tools rewrite-imports`: the one tool allowed to rewrite many files (owner's decision O1, 2026-12-03).
//
// When code moves into a package, every importer must name the new place in the same change, with no shim left
// behind (packages plan R12). This rewrites module specifiers only, never anything else, so every rewrite is a
// one-word diff a reviewer can scan:
//   - in code: `from "x"`, `import "x"`, `import("x")`, `require("x")`, `vi.mock("x")` (and doMock / importActual);
//   - in JSON (package.json, tsconfig*.json): any string that is the specifier (a dependency name, an `extends`).
// A specifier is rewritten when it equals `from` or starts with `from/` (a subpath keeps its tail).

import { z } from "zod";

/** One rename: `from` (a package name or path prefix) becomes `to`. */
export interface SpecifierRewrite {
	readonly from: string;
	readonly to: string;
}

/** A file's new text and how many specifiers changed in it. */
export interface RewriteResult {
	readonly text: string;
	readonly changes: number;
}

/** The specifier after the first rewrite that names it, or the specifier unchanged. */
export function rewriteSpecifier(specifier: string, rewrites: readonly SpecifierRewrite[]): string {
	for (const { from, to } of rewrites) {
		if (specifier === from) {
			return to;
		}
		if (specifier.startsWith(`${from}/`)) {
			return `${to}${specifier.slice(from.length)}`;
		}
	}
	return specifier;
}

/** A module specifier in code, with what leads it and its quote kept apart so only the name changes. */
const CODE_SPECIFIER =
	/(?<lead>\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*|\bvi\.(?:mock|doMock|importActual)\s*\(\s*)(?<quote>["'])(?<specifier>[^"'\n]+)\k<quote>/gu;

/** A JSON string (a key or a value). */
const JSON_STRING = /"(?<value>[^"\\\n]+)"/gu;

const CodeGroupsSchema = z.object({ lead: z.string(), quote: z.string(), specifier: z.string() });
const JsonGroupsSchema = z.object({ value: z.string() });

/** One way to find specifiers: the pattern, how its groups parse, and how a rewritten one is written back. */
interface SpecifierSyntax<Groups> {
	readonly pattern: RegExp;
	readonly groups: z.ZodType<Groups>;
	readonly specifierOf: (groups: Groups) => string;
	readonly render: (groups: Groups, rewritten: string) => string;
}

const CODE_SYNTAX: SpecifierSyntax<z.output<typeof CodeGroupsSchema>> = {
	pattern: CODE_SPECIFIER,
	groups: CodeGroupsSchema,
	specifierOf: (groups) => groups.specifier,
	render: (groups, rewritten) => `${groups.lead}${groups.quote}${rewritten}${groups.quote}`,
};

const JSON_SYNTAX: SpecifierSyntax<z.output<typeof JsonGroupsSchema>> = {
	pattern: JSON_STRING,
	groups: JsonGroupsSchema,
	specifierOf: (groups) => groups.value,
	render: (_groups, rewritten) => `"${rewritten}"`,
};

function rewriteWith<Groups>(source: string, syntax: SpecifierSyntax<Groups>, rewrites: readonly SpecifierRewrite[]): RewriteResult {
	let changes = 0;
	let text = "";
	let copiedUpTo = 0;
	for (const match of source.matchAll(syntax.pattern)) {
		const groups = syntax.groups.parse(match.groups);
		const specifier = syntax.specifierOf(groups);
		const rewritten = rewriteSpecifier(specifier, rewrites);
		if (rewritten !== specifier) {
			const [whole] = match;
			text += source.slice(copiedUpTo, match.index) + syntax.render(groups, rewritten);
			copiedUpTo = match.index + whole.length;
			changes += 1;
		}
	}
	return { text: text + source.slice(copiedUpTo), changes };
}

/** Every module specifier a TypeScript / JavaScript source names, in order (the same syntax {@link rewriteCode} rewrites). */
export function specifiersIn(source: string): string[] {
	return [...source.matchAll(CODE_SPECIFIER)].map((match) => CodeGroupsSchema.parse(match.groups).specifier);
}

/** Rewrites the module specifiers of a TypeScript / JavaScript source. */
export function rewriteCode(source: string, rewrites: readonly SpecifierRewrite[]): RewriteResult {
	return rewriteWith(source, CODE_SYNTAX, rewrites);
}

/** Rewrites every JSON string that is (or starts with) a renamed specifier: dependency names, `extends`. */
export function rewriteJson(source: string, rewrites: readonly SpecifierRewrite[]): RewriteResult {
	return rewriteWith(source, JSON_SYNTAX, rewrites);
}

/** The rewriter for a file name: JSON for `.json`, code for every other kind it is given. */
export function rewriteFile(fileName: string, source: string, rewrites: readonly SpecifierRewrite[]): RewriteResult {
	return fileName.endsWith(".json") ? rewriteJson(source, rewrites) : rewriteCode(source, rewrites);
}

const RewriteGroupsSchema = z.object({ from: z.string(), to: z.string() });

/** Parses `--map from=to` arguments: the rewrites, or the first argument that is not one. */
export function parseRewrites(maps: readonly string[]): { readonly rewrites: SpecifierRewrite[] } | { readonly error: string } {
	const rewrites: SpecifierRewrite[] = [];
	for (const map of maps) {
		const parsed = RewriteGroupsSchema.safeParse(/^(?<from>[^=]+)=(?<to>[^=]+)$/u.exec(map)?.groups);
		if (!parsed.success) {
			return { error: `--map needs from=to, got "${map}"` };
		}
		rewrites.push(parsed.data);
	}
	return { rewrites };
}
