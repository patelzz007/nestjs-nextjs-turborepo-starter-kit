/**
 * Per-table scope of every system operation's RLS bypass (ADR 012) — rendered from the registry.
 *
 * A system operation used to bypass RLS on every table. Now each policy admits one only through
 * `app_rls_bypass_on('<its own table>')`, which this module renders from `SYSTEM_OPERATIONS[op].scope`
 * (src/prisma/system-operation.registry.ts) into `prisma/rls/02-functions.sql`:
 *
 *   app_rls_bypass_on(table) = app_rls_bypass() AND <the session's operation lists that table>
 *
 * The SQL is committed with the rest of the generated security SQL (a scope change shows up as a
 * reviewable diff of the database's enforcement); `generated-sql.spec.ts` fails when it no longer
 * matches the registry. Regenerate with `pnpm --filter @workspace/api db:generate-security`.
 */

/** The registry's view this module needs: each operation's table scope. */
export type ScopedOperations = Readonly<Record<string, { readonly scope: { readonly kind: "tables"; readonly tables: readonly string[] } }>>;

/** Operation names and table names are interpolated as SQL literals: only these shapes are accepted. */
const SAFE_OPERATION = /^[a-z_]+(?:\.[a-z_]+)+$/;
const SAFE_TABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Thrown when the registry names a table the RLS manifest does not know, or an unsafe identifier.
 *
 * **How to use:** `catch (error) { if (error instanceof SystemOperationScopeError) … }`.
 * **Where to use:** the security generator and its tests.
 * **Design:** named error type (callers branch on the type, not the message).
 */
export class SystemOperationScopeError extends Error {
	/**
	 * Names the error so logs and `instanceof` agree.
	 *
	 * **How to use:** `throw new SystemOperationScopeError("…")`.
	 * **Where to use:** this module's guards.
	 * **Design:** plain `Error` subclass (Liskov-safe).
	 */
	public constructor(message: string) {
		super(message);
		this.name = "SystemOperationScopeError";
	}
}

/**
 * Every `operation → table` the registry declares that is not a known table, as `op: table`.
 *
 * **How to use:** `expect(findUnknownScopeTables(SYSTEM_OPERATIONS, schemaTables)).toEqual([])`.
 * **Where to use:** the generator (before rendering) and a product test that checks the registry.
 * **Design:** pure query (reports every problem at once).
 */
export function findUnknownScopeTables(operations: ScopedOperations, knownTables: ReadonlySet<string>): string[] {
	return Object.entries(operations).flatMap(([operation, definition]): string[] =>
		definition.scope.tables.filter((table: string): boolean => !knownTables.has(table)).map((table: string): string => `${operation}: ${table}`),
	);
}

/**
 * One `WHEN '<operation>' THEN …` branch; an unsafe operation or table name is refused.
 *
 * **Design:** private guard + renderer (sorted, de-duplicated tables: deterministic SQL).
 */
function caseBranch(operation: string, scope: ScopedOperations[string]["scope"]): string {
	if (!SAFE_OPERATION.test(operation)) {
		throw new SystemOperationScopeError(`Unsafe system operation name: ${operation}`);
	}
	if (scope.tables.length === 0) {
		return `    WHEN '${operation}' THEN false -- no tables`;
	}
	const unsafe: string | undefined = scope.tables.find((table: string): boolean => !SAFE_TABLE.test(table));
	if (unsafe !== undefined) {
		throw new SystemOperationScopeError(`Unsafe table name in ${operation}: ${unsafe}`);
	}
	const tables: string = [...new Set(scope.tables)]
		.sort((a: string, b: string): number => a.localeCompare(b))
		.map((table: string): string => `'${table}'`)
		.join(", ");
	return `    WHEN '${operation}' THEN table_name IN (${tables})`;
}

/**
 * The `CREATE OR REPLACE FUNCTION app_rls_bypass_on(table_name)` statement (and its comment): one CASE
 * branch per operation, in name order. An operation the registry does not list matches no branch and
 * bypasses nothing — a stray `app.system_operation` value can never widen access.
 *
 * PL/pgSQL, so the planner never inlines it. Every policy calls it as `(SELECT app_rls_bypass_on('<table>'))`
 * (`systemBypass`), an InitPlan PostgreSQL runs once per query, so inlining saves nothing at run time. As an
 * SQL function it was inlined anyway: the whole CASE (one branch per registered operation) was copied into every
 * policy and re-planned for every table a policy reaches through another (FileVariant → StoredFile →
 * RewardImage …). Planning one FileVariant read took 85–120 ms (3 ms not inlined), which made a 2 ms reward
 * list a 400 ms request and failed the load nightly from 2026-11-19.
 *
 * **How to use:** `buildSystemOperationScopesSql(SYSTEM_OPERATIONS, schemaTables)` into the functions file.
 * **Where to use:** the product's security generator.
 * **Design:** pure renderer from the registry (single source of truth; fails closed for unknown operations).
 */
export function buildSystemOperationScopesSql(operations: ScopedOperations, knownTables: ReadonlySet<string>): string {
	const unknown: string[] = findUnknownScopeTables(operations, knownTables);
	if (unknown.length > 0) {
		throw new SystemOperationScopeError(`System operation scopes name tables the RLS manifest does not know: ${unknown.join(", ")}`);
	}
	const branches: string = Object.entries(operations)
		.sort(([a], [b]): number => a.localeCompare(b))
		.map(([operation, definition]): string => caseBranch(operation, definition.scope))
		.join("\n");
	return `CREATE OR REPLACE FUNCTION app_rls_bypass_on(table_name text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
BEGIN
  RETURN public.app_rls_bypass() AND CASE public.app_system_operation()
${branches}
    ELSE false
  END;
END;
$$;

COMMENT ON FUNCTION app_rls_bypass_on(text) IS
  'ADR 012: true only when the session runs an allowlisted system operation whose registry scope lists table_name.';`;
}
