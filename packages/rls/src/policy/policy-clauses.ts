/** What one policy says: its command (left out: every command) and its USING / WITH CHECK conditions. */
export interface PolicyClauses {
	readonly command?: "SELECT" | "INSERT" | "UPDATE" | "DELETE";
	readonly using?: string;
	readonly withCheck?: string;
}

/**
 * The same condition for the rows a policy reads (USING) and the rows it writes (WITH CHECK).
 *
 * **How to use:** `owner: (table) => bothWays(`"userId" = (SELECT app_current_user_id())`)`.
 * **Where to use:** a product's rule catalogue.
 * **Design:** pure factory (one predicate, both directions: no read/write drift).
 */
export function bothWays(predicate: string): PolicyClauses {
	return { using: predicate, withCheck: predicate };
}

/**
 * The table's scoped system-operation bypass (ADR 012): only an operation whose registry scope lists the table.
 *
 * **How to use:** `` `${systemBypass(table)} OR …` `` inside a policy condition.
 * **Where to use:** every policy and boundary that admits system operations.
 * **Design:** pure SQL builder (InitPlan form, evaluated once per statement).
 */
export function systemBypass(table: string): string {
	return `(SELECT app_rls_bypass_on('${table}'))`;
}

/**
 * Thrown when a policy declaration cannot be turned into safe SQL.
 *
 * **How to use:** `expect(() => renderPolicies(inputs)).toThrow(PolicyDeclarationError)`.
 * **Where to use:** the security generator and its tests.
 * **Design:** named error type (callers branch on the type, not the message).
 */
export class PolicyDeclarationError extends Error {
	/**
	 * Names the error so logs and `instanceof` agree.
	 *
	 * **How to use:** `throw new PolicyDeclarationError("…")`.
	 * **Where to use:** the generator's guards.
	 * **Design:** plain `Error` subclass (Liskov-safe).
	 */
	public constructor(message: string) {
		super(message);
		this.name = "PolicyDeclarationError";
	}
}
