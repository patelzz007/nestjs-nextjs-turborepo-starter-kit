import { PolicyDeclarationError } from "./policy-clauses";

/** A PostgreSQL identifier the generator interpolates (a table, column or role name). */
export const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * `value` checked against `pattern`; the declaration is rejected otherwise, so nothing unvalidated reaches SQL.
 *
 * **How to use:** `checked(column, SAFE_IDENTIFIER, "column")`.
 * **Where to use:** before any declared value is interpolated into generated SQL.
 * **Design:** guard (allowlist validation, never escaping).
 */
export function checked(value: string, pattern: RegExp, what: string): string {
	if (!pattern.test(value)) {
		throw new PolicyDeclarationError(`Unsafe ${what}: ${value}`);
	}
	return value;
}

/**
 * Checks a table name before it is interpolated.
 *
 * **How to use:** `` `public."${checkedTable(table)}"` ``.
 * **Where to use:** wherever a table name enters generated SQL.
 * **Design:** specialisation of {@link checked} (DRY).
 */
export function checkedTable(table: string): string {
	return checked(table, SAFE_IDENTIFIER, "table name");
}
