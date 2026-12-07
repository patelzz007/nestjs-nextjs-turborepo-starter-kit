import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import { namedGroup } from "../check/regex-groups";

/**
 * The apply plan: the order a product's generated security SQL runs in. A file may only call helpers and roles
 * created at or above its own layer (roles, then functions, then triggers, then policies, then grants).
 *
 * The plan is validated before anything touches the database:
 * - every listed file must exist, and every `*.sql` in the folder must be listed (a stray hand-written file fails here);
 * - every `app_*()` call must appear at or after the file that defines it, so a helper used before its definition
 *   fails HERE instead of against a fresh database;
 * - each helper may be defined in exactly one file, and each role used only after it is created.
 */

/** Where the generated SQL lives and the order it is applied in (paths relative to the product's root). */
export interface RlsApplyLayout {
	/** The folder holding only generated SQL (`prisma/rls`). */
	readonly folder: string;
	/** Every file of the folder, in apply order (`prisma/rls/01-roles.sql`, …). */
	readonly order: readonly string[];
}

/** One SQL file in the plan. `path` is the root-relative path shown in errors. */
export interface RlsPlanFile {
	readonly path: string;
	readonly sql: string;
}

/** `CREATE [OR REPLACE] FUNCTION [schema.]name(` — records where a helper is defined. */
const HELPER_DEFINE_PATTERN = /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:[a-z_][a-z0-9_]*\.)?(?<name>[a-z_][a-z0-9_]*)\s*\(/gi;

/** Any `app_*(` call — the RLS helper namespace (policies, function bodies, GRANTs). */
const HELPER_CALL_PATTERN = /\b(?<name>app_[a-z0-9_]+)\s*\(/g;

/** `CREATE ROLE name` — records where a role is created. */
const ROLE_DEFINE_PATTERN = /\bCREATE\s+ROLE\s+(?<name>[a-z_][a-z0-9_]*)/gi;

/** A dollar-quote opening tag (`$$`, `$body$`). */
const DOLLAR_TAG = /^\$[A-Za-z_0-9]*\$/;

/** How far ahead a dollar-quote tag is looked for. */
const DOLLAR_TAG_LOOKAHEAD = 64;

/** A helper or role defined, or used, at an offset of a file. */
interface DependencyToken {
	readonly kind: "define" | "use";
	readonly name: string;
	readonly offset: number;
}

/**
 * The 1-based line of `offset` in `sql`, for error messages.
 *
 * **Design:** private pure helper.
 */
function lineOf(sql: string, offset: number): number {
	return sql.slice(0, offset).split("\n").length;
}

/**
 * The offset just past the single-quoted string that opens at `start` ('' escapes a quote); the end when unclosed.
 *
 * **Design:** private scanner step.
 */
function endOfQuoted(sql: string, start: number): number {
	let index = start + 1;
	while (index < sql.length) {
		if (sql.startsWith("''", index)) {
			index += 2;
		} else if (sql.startsWith("'", index)) {
			return index + 1;
		} else {
			index += 1;
		}
	}
	return sql.length;
}

/**
 * The offset just past `marker`'s next occurrence from `from`; the end when there is none.
 *
 * **Design:** private scanner step.
 */
function endOf(sql: string, marker: string, from: number): number {
	const close = sql.indexOf(marker, from);
	return close === -1 ? sql.length : close + marker.length;
}

/**
 * Replaces SQL comments with spaces so their text can never be mistaken for a dependency (e.g. a header comment
 * mentioning `app_owns()`). Length- and newline-preserving: token offsets and line numbers stay valid. Single-quoted
 * strings and dollar-quoted bodies (`$$ … $$`) are kept verbatim.
 *
 * **How to use:** `findHandWrittenRevokes(stripSqlComments(sql), role)`.
 * **Where to use:** before scanning SQL text for references.
 * **Design:** small lexer (strings, dollar quotes, comments) instead of a regex that would misread nested quotes.
 */
export function stripSqlComments(sql: string): string {
	let out = "";
	let index = 0;
	while (index < sql.length) {
		const dollar = DOLLAR_TAG.exec(sql.slice(index, index + DOLLAR_TAG_LOOKAHEAD));
		let end: number;
		let isComment = false;
		if (sql.startsWith("'", index)) {
			end = endOfQuoted(sql, index);
		} else if (dollar !== null) {
			const [tag] = dollar;
			end = endOf(sql, tag, index + tag.length);
		} else if (sql.startsWith("--", index)) {
			end = endOf(sql, "\n", index) - (sql.includes("\n", index) ? 1 : 0);
			isComment = true;
		} else if (sql.startsWith("/*", index)) {
			end = endOf(sql, "*/", index + 2);
			isComment = true;
		} else {
			end = index + 1;
		}
		const piece = sql.slice(index, end);
		out += isComment ? piece.replace(/[^\n]/g, " ") : piece;
		index = end;
	}
	return out;
}

/**
 * Tokens in text order. A definition is recorded at its `CREATE` keyword, before the name it defines, so a file that
 * defines a helper (or role) and then uses it always lists the definition first; no two tokens share an offset.
 *
 * **Design:** private comparator.
 */
function byOffset(a: DependencyToken, b: DependencyToken): number {
	return a.offset - b.offset;
}

/**
 * Every helper definition and call in one file, in text order (comments ignored).
 *
 * **Design:** private tokeniser.
 */
function collectHelperTokens(sql: string): DependencyToken[] {
	const code = stripSqlComments(sql);
	const defines = [...code.matchAll(HELPER_DEFINE_PATTERN)].map((match: RegExpExecArray): DependencyToken => ({
		kind: "define",
		name: namedGroup(match, "name").toLowerCase(),
		offset: match.index,
	}));
	const uses = [...code.matchAll(HELPER_CALL_PATTERN)].map((match: RegExpExecArray): DependencyToken => ({
		kind: "use",
		name: namedGroup(match, "name").toLowerCase(),
		offset: match.index,
	}));
	// A `CREATE FUNCTION app_foo(` header matches both patterns: the definition (at `CREATE`) sorts first, so a file may
	// define a helper and call it.
	return [...defines, ...uses].sort(byOffset);
}

/**
 * Asserts every `app_*()` call happens at or after the point its helper is defined, walking the plan in apply order.
 * Mirrors PostgreSQL: SQL function bodies and policies are validated when created, so a helper referenced by an
 * earlier file cannot exist on a fresh database.
 *
 * **How to use:** `assertRlsHelperDependencies([{ path, sql }, …])` in apply order.
 * **Where to use:** {@link buildRlsApplyPlan}, and tests over generated SQL.
 * **Design:** fail-fast validation before any SQL runs (a fresh database is simulated, not needed).
 */
export function assertRlsHelperDependencies(files: readonly RlsPlanFile[]): void {
	const definedBy = new Map<string, string>();

	for (const [position, file] of files.entries()) {
		for (const token of collectHelperTokens(file.sql)) {
			const existing = definedBy.get(token.name);
			if (token.kind === "define") {
				if (existing !== undefined && existing !== file.path) {
					throw new Error(`${file.path} redefines ${token.name}() — already defined in ${existing}. Each helper must be defined in exactly one file.`);
				}
				definedBy.set(token.name, file.path);
			} else if (existing === undefined) {
				const laterDefiner = files
					.slice(position + 1)
					.find((later: RlsPlanFile): boolean => collectHelperTokens(later.sql).some((t: DependencyToken): boolean => t.kind === "define" && t.name === token.name));
				const where = laterDefiner === undefined ? "no file of the apply order" : laterDefiner.path;
				throw new Error(
					`${file.path} uses ${token.name}() at line ${String(lineOf(file.sql, token.offset))} before it is defined (defined in: ${where}). ` +
						"A fresh database applies the files in apply order and would fail here. Define the function earlier and regenerate.",
				);
			}
		}
	}
}

/**
 * `value` with every regular-expression metacharacter escaped.
 *
 * **Design:** private pure helper.
 */
function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Role tokens in one file: `CREATE ROLE x` definitions and bare references to any role in `roleNames` (GRANT … TO x,
 * SET ROLE x, …). Comments are ignored; a quoted mention such as `rolname = 'x'` (the existence check guarding a
 * CREATE ROLE) is not a use.
 *
 * **Design:** private tokeniser.
 */
function collectRoleTokens(sql: string, roleNames: ReadonlySet<string>): DependencyToken[] {
	const code = stripSqlComments(sql);
	const tokens: DependencyToken[] = [];
	const definitionOffsets = new Set<number>();

	for (const match of code.matchAll(ROLE_DEFINE_PATTERN)) {
		const name = namedGroup(match, "name").toLowerCase();
		const [definition] = match;
		definitionOffsets.add(match.index + definition.length - name.length);
		tokens.push({ kind: "define", name, offset: match.index });
	}

	for (const role of roleNames) {
		const usePattern = new RegExp(`(?<![\\w'"])${escapeRegExp(role)}(?![\\w'"])`, "gi");
		for (const match of code.matchAll(usePattern)) {
			if (!definitionOffsets.has(match.index)) {
				tokens.push({ kind: "use", name: role, offset: match.index });
			}
		}
	}

	return tokens.sort(byOffset);
}

/**
 * Asserts every role the plan creates is referenced only at or after its `CREATE ROLE`, walking files in apply
 * order, and is created in exactly one file. On a fresh cluster a GRANT to a not-yet-created role aborts the apply
 * with `role "…" does not exist` (roles are cluster-wide, so long-lived dev clusters never notice).
 *
 * **How to use:** `assertRlsRoleDependencies([{ path, sql }, …])` in apply order.
 * **Where to use:** {@link buildRlsApplyPlan}, and tests over generated SQL.
 * **Design:** fail-fast validation (catches what only a fresh cluster would show).
 */
export function assertRlsRoleDependencies(files: readonly RlsPlanFile[]): void {
	const roleNames = new Set<string>(
		files.flatMap((file: RlsPlanFile): string[] =>
			[...stripSqlComments(file.sql).matchAll(ROLE_DEFINE_PATTERN)].map((match: RegExpExecArray): string => namedGroup(match, "name").toLowerCase()),
		),
	);

	const createdBy = new Map<string, string>();
	for (const file of files) {
		for (const token of collectRoleTokens(file.sql, roleNames)) {
			const existing = createdBy.get(token.name);
			if (token.kind === "define") {
				if (existing !== undefined && existing !== file.path) {
					throw new Error(`${file.path} creates role ${token.name} — already created in ${existing}. Each role must be created in exactly one file.`);
				}
				createdBy.set(token.name, file.path);
			} else if (existing === undefined) {
				throw new Error(
					`${file.path} uses role ${token.name} at line ${String(lineOf(file.sql, token.offset))} before it is created. ` +
						"A fresh cluster applies the files in apply order and would fail here. Declare the role and regenerate.",
				);
			}
		}
	}
}

/**
 * Asserts the registered plan and the files in the folder are the same set.
 *
 * **How to use:** `assertPlanMatchesDisk(layout, ["prisma/rls/01-roles.sql", …])`.
 * **Where to use:** {@link buildRlsApplyPlan}; tests pass the file list directly.
 * **Design:** pure set comparison (disk access stays in the caller).
 */
export function assertPlanMatchesDisk(layout: RlsApplyLayout, diskFiles: readonly string[]): void {
	const orderSet = new Set(layout.order);
	const diskSet = new Set(diskFiles);

	const notOnDisk = layout.order.filter((path: string): boolean => !diskSet.has(path));
	if (notOnDisk.length > 0) {
		throw new Error(`The apply order lists files that do not exist: ${notOnDisk.join(", ")}. Generate them first.`);
	}

	const notInOrder = diskFiles.filter((path: string): boolean => !orderSet.has(path));
	if (notInOrder.length > 0) {
		throw new Error(
			`SQL files in ${layout.folder} that the generator does not write: ${notInOrder.join(", ")}. ${layout.folder} holds only generated SQL — move what they do into the declarations and delete them.`,
		);
	}
}

/**
 * The `*.sql` files of the layout's folder, root-relative and sorted; none when the folder does not exist.
 *
 * **Design:** private I/O helper (the only disk listing in the module).
 */
function sqlFilesIn(rootDir: string, folder: string): string[] {
	const directory = resolve(rootDir, folder);
	if (!existsSync(directory)) {
		return [];
	}
	return readdirSync(directory)
		.filter((name: string): boolean => name.endsWith(".sql"))
		.sort((a: string, b: string): number => a.localeCompare(b))
		.map((name: string): string => `${folder}/${name}`);
}

/**
 * Builds the validated apply plan under `rootDir`: checks the folder against the order, then the helper and role
 * dependency order, and returns the absolute file paths in apply order. Throws before any SQL runs if a check fails.
 *
 * **How to use:** `const paths = buildRlsApplyPlan(process.cwd(), { folder: "prisma/rls", order: RLS_APPLY_ORDER })`.
 * **Where to use:** the product's `db:apply-security` script, before connecting.
 * **Design:** Facade over the three validations (validate everything, then act).
 */
export function buildRlsApplyPlan(rootDir: string, layout: RlsApplyLayout): string[] {
	assertPlanMatchesDisk(layout, sqlFilesIn(rootDir, layout.folder));

	const files: RlsPlanFile[] = layout.order.map((path: string): RlsPlanFile => ({ path, sql: readFileSync(resolve(rootDir, path), "utf8") }));
	assertRlsHelperDependencies(files);
	assertRlsRoleDependencies(files);

	return layout.order.map((path: string): string => resolve(rootDir, path));
}
