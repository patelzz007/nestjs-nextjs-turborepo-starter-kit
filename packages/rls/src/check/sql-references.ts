import { namedGroup } from "./regex-groups";

/**
 * Checks the hand-written SQL of a product's security building blocks (helper functions, one-off policy rules)
 * against its Prisma schema, so a renamed table or column fails a unit test instead of a production query.
 * PostgreSQL itself only notices when a function or policy first runs.
 *
 * What it reads, in the style the building blocks are written in:
 * - `public."Table" alias` (or `public."Table" AS alias`): the table must exist;
 * - `alias."column"` and `alias.column`, `"Table"."column"`: the column must be one of that table's;
 * - a bare `"column"` in a one-off rule: one of the rule table's columns, or of a table the clause names.
 */

/** A table of the schema and every field name its model declares. */
export type SchemaColumns = ReadonlyMap<string, ReadonlySet<string>>;

/** One reference the schema does not have. */
export interface UnknownReference {
	readonly reference: string;
	readonly problem: string;
}

const MODEL_BLOCK = /\nmodel\s+(?<name>\w+)\s*\{(?<body>[\s\S]*?)\n\}/g;
const FIELD_LINE = /^\s+(?<field>\w+)\s+\w/;
const ALIASED_TABLE = /public\."(?<table>\w+)"(?:\s+AS)?\s+(?<alias>[a-z_][a-z0-9_]*)\b/g;
const NAMED_TABLE = /public\."(?<table>\w+)"/g;
const ALIAS_COLUMN = /\b(?<alias>[a-z_][a-z0-9_]*)\.(?<column>"\w+"|[a-z_][a-z0-9_]*)/g;
const TABLE_COLUMN = /"(?<table>\w+)"\."(?<column>\w+)"/g;
const BARE_QUOTED = /(?<![.\w"])"(?<column>\w+)"(?![.\w])/g;

/** Lower-case words that follow a table name but are not an alias. */
const NOT_AN_ALIAS: ReadonlySet<string> = new Set(["where", "on", "join", "inner", "left", "set", "using", "as", "for", "to", "from"]);

/**
 * Every model of the schema, with its field names (a relation field is harmless: SQL never names it).
 *
 * **How to use:** `const columns = readSchemaColumns(readFileSync("prisma/schema.prisma", "utf8"))`.
 * **Where to use:** tests that check hand-written security SQL against the schema.
 * **Design:** pure parser (string in, map out; no Prisma runtime needed).
 */
export function readSchemaColumns(schema: string): SchemaColumns {
	const tables = new Map<string, ReadonlySet<string>>();
	for (const match of schema.matchAll(MODEL_BLOCK)) {
		const fields = namedGroup(match, "body")
			.split("\n")
			.flatMap((line: string): string[] => {
				const field = FIELD_LINE.exec(line);
				return field === null ? [] : [namedGroup(field, "field")];
			});
		tables.set(namedGroup(match, "name"), new Set(fields));
	}
	return tables;
}

/**
 * The PostgreSQL text of the SQL with its `--` comments and '…' string literals removed (they name no columns).
 *
 * **Design:** private normaliser.
 */
function codeOnly(sqlText: string): string {
	return sqlText.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");
}

/**
 * Each alias of the SQL and the tables it stands for (an alias may be reused for another table elsewhere).
 *
 * **Design:** private scanner.
 */
function aliasesOf(code: string): ReadonlyMap<string, ReadonlySet<string>> {
	const aliases = new Map<string, Set<string>>();
	for (const match of code.matchAll(ALIASED_TABLE)) {
		const alias = namedGroup(match, "alias");
		if (NOT_AN_ALIAS.has(alias)) {
			continue;
		}
		const tables = aliases.get(alias) ?? new Set<string>();
		tables.add(namedGroup(match, "table"));
		aliases.set(alias, tables);
	}
	return aliases;
}

/**
 * Whether any of `tables` has `column`.
 *
 * **Design:** private predicate.
 */
function hasColumn(columns: SchemaColumns, tables: Iterable<string>, column: string): boolean {
	return [...tables].some((table: string): boolean => columns.get(table)?.has(column) === true);
}

/**
 * `alias."column"` or `alias.column`: the column without its quotes.
 *
 * **Design:** private normaliser.
 */
function aliasColumnOf(match: RegExpMatchArray): string {
	return namedGroup(match, "column").replaceAll('"', "");
}

/**
 * The references in `sqlText` the schema does not have. `rowTable` is the table a policy's bare `"column"` refers
 * to (a one-off rule's own table); without it (a function body) bare columns are not checked.
 *
 * **How to use:** `expect(findUnknownReferences(APP_OWNS, columns)).toEqual([])`.
 * **Where to use:** a product test over every hand-written function body and one-off policy rule.
 * **Design:** pure static check (reports every problem at once; a rename fails a unit test, not production).
 */
export function findUnknownReferences(sqlText: string, columns: SchemaColumns, rowTable?: string): UnknownReference[] {
	const code = codeOnly(sqlText);
	const problems: UnknownReference[] = [];
	const named = new Set<string>();
	for (const match of code.matchAll(NAMED_TABLE)) {
		const [reference] = match;
		const table = namedGroup(match, "table");
		named.add(table);
		if (!columns.has(table)) {
			problems.push({ reference, problem: `no table ${table}` });
		}
	}
	const aliases = aliasesOf(code);
	for (const match of code.matchAll(ALIAS_COLUMN)) {
		const [reference] = match;
		const tables = aliases.get(namedGroup(match, "alias"));
		if (tables === undefined) {
			continue;
		}
		const column = aliasColumnOf(match);
		if (!hasColumn(columns, tables, column)) {
			problems.push({ reference, problem: `no column ${column} on ${[...tables].join(" or ")}` });
		}
	}
	for (const match of code.matchAll(TABLE_COLUMN)) {
		const [reference] = match;
		const table = namedGroup(match, "table");
		const column = namedGroup(match, "column");
		if (columns.has(table) && !hasColumn(columns, [table], column)) {
			problems.push({ reference, problem: `no column ${column} on ${table}` });
		}
	}
	if (rowTable !== undefined) {
		const inScope = [rowTable, ...named];
		for (const match of code.matchAll(BARE_QUOTED)) {
			const [reference] = match;
			const column = namedGroup(match, "column");
			if (!columns.has(column) && !hasColumn(columns, inScope, column)) {
				problems.push({ reference, problem: `no column ${column} on ${inScope.join(" or ")}` });
			}
		}
	}
	return problems;
}
