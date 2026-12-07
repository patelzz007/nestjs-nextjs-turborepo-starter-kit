/**
 * Table privileges WITHHELD from the runtime role.
 *
 * A generated grants file grants SELECT/INSERT/UPDATE/DELETE on EVERY table to the runtime role (so tables created by
 * later migrations work), which would silently undo any per-table REVOKE written earlier. Instead, every table that
 * must stay append-only (audit trails) or never-deleted (soft-delete-only data) is declared in ONE list, and the apply
 * appends the REVOKEs built here to the grants file in the SAME transaction (no window where the privilege is back),
 * then verifies against the live catalog that the role really lacks each privilege.
 */

/** A table privilege that may be withheld from the runtime role. */
export type WithheldPrivilege = "UPDATE" | "DELETE";

/** One table and the privileges withheld on it. */
export interface WithheldPrivilegeEntry {
	readonly table: string;
	readonly privileges: readonly WithheldPrivilege[];
}

/** A PostgreSQL identifier this module will interpolate (a table name: letters, digits and underscores). */
const SAFE_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The declared entries in a stable (alphabetical) order.
 *
 * **How to use:** `const entries = listWithheldPrivileges(APP_RUNTIME_WITHHELD_PRIVILEGES)`.
 * **Where to use:** before building the REVOKEs or the security manifest.
 * **Design:** pure normaliser (deterministic order).
 */
export function listWithheldPrivileges(declared: Readonly<Record<string, readonly WithheldPrivilege[] | undefined>>): WithheldPrivilegeEntry[] {
	return Object.entries(declared)
		.flatMap(([table, privileges]: [string, readonly WithheldPrivilege[] | undefined]): WithheldPrivilegeEntry[] => (privileges === undefined ? [] : [{ table, privileges }]))
		.sort((left: WithheldPrivilegeEntry, right: WithheldPrivilegeEntry): number => left.table.localeCompare(right.table));
}

/**
 * Thrown when a declared entry cannot be turned into safe SQL.
 *
 * **How to use:** `expect(() => buildWithheldPrivilegeRevocationSql(entries, revocation)).toThrow(WithheldPrivilegeDeclarationError)`.
 * **Where to use:** the apply step and its tests.
 * **Design:** named error type (callers branch on the type, not the message).
 */
export class WithheldPrivilegeDeclarationError extends Error {
	/**
	 * Names the error so logs and `instanceof` agree.
	 *
	 * **How to use:** `throw new WithheldPrivilegeDeclarationError("…")`.
	 * **Where to use:** this module's guards.
	 * **Design:** plain `Error` subclass (Liskov-safe).
	 */
	public constructor(message: string) {
		super(message);
		this.name = "WithheldPrivilegeDeclarationError";
	}
}

/** Where the REVOKEs come from, as their first line names it. */
export interface WithheldPrivilegeRevocation {
	readonly role: string;
	/** One line naming the declaration (`prisma/security/withheld-privileges.ts (APP_RUNTIME_WITHHELD_PRIVILEGES)`). */
	readonly source: string;
}

/**
 * The REVOKE statements for `entries` — appended after the blanket grant. Rejects identifiers that are not plain
 * identifiers and entries without a privilege, so nothing unvalidated is ever interpolated into SQL.
 *
 * **How to use:** `grantsSql + "\n" + buildWithheldPrivilegeRevocationSql(entries, { role: "app_runtime", source })`.
 * **Where to use:** the apply step, in the same transaction as the grants file.
 * **Design:** guard + renderer (refuses rather than escapes unsafe input).
 */
export function buildWithheldPrivilegeRevocationSql(entries: readonly WithheldPrivilegeEntry[], revocation: WithheldPrivilegeRevocation): string {
	const { role } = revocation;
	if (!SAFE_IDENTIFIER.test(role)) {
		throw new WithheldPrivilegeDeclarationError(`Unsafe role identifier: ${role}`);
	}
	const statements: string[] = entries.map((entry: WithheldPrivilegeEntry): string => {
		if (!SAFE_IDENTIFIER.test(entry.table)) {
			throw new WithheldPrivilegeDeclarationError(`Unsafe table identifier: ${entry.table}`);
		}
		if (entry.privileges.length === 0) {
			throw new WithheldPrivilegeDeclarationError(`No privilege declared for ${entry.table}`);
		}
		return `REVOKE ${[...new Set(entry.privileges)].join(", ")} ON TABLE public."${entry.table}" FROM ${role};`;
	});
	return [`-- Generated from ${revocation.source}`, ...statements].join("\n");
}

/**
 * Declared tables that are not schema tables (typo, renamed or dropped table) — each is a declaration error.
 *
 * **How to use:** `expect(findUnknownWithheldPrivilegeTables(entries, schemaTables)).toEqual([])`.
 * **Where to use:** a product test and the apply step.
 * **Design:** pure query (reports every problem at once).
 */
export function findUnknownWithheldPrivilegeTables(entries: readonly WithheldPrivilegeEntry[], schemaTables: ReadonlySet<string>): string[] {
	return entries.filter((entry: WithheldPrivilegeEntry): boolean => !schemaTables.has(entry.table)).map((entry: WithheldPrivilegeEntry): string => entry.table);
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
 * Hand-written `REVOKE … ON TABLE … FROM <role>` statements in security SQL (comments already stripped). They are
 * always undone by the blanket grant, so they give a false sense of protection — the table belongs in the declared
 * list instead.
 *
 * **How to use:** `expect(findHandWrittenRevokes(stripSqlComments(sql), "app_runtime")).toEqual([])`.
 * **Where to use:** a product test over its security SQL.
 * **Design:** pure scanner (flags a pattern that silently does nothing).
 */
export function findHandWrittenRevokes(sqlWithoutComments: string, role: string): string[] {
	const pattern = new RegExp(`^\\s*REVOKE\\s+[^;]*?\\s+ON\\s+(?:TABLE\\s+)?(?!ALL\\s+TABLES)[^;]*?\\s+FROM\\s+${escapeRegExp(role)}\\s*;`, "gim");
	return [...sqlWithoutComments.matchAll(pattern)].map(([statement]: RegExpExecArray): string => statement.trim());
}
