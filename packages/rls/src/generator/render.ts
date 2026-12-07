import { checked, checkedTable, SAFE_IDENTIFIER } from "../policy/checked";
import { PolicyDeclarationError, type PolicyClauses } from "../policy/policy-clauses";

/**
 * The renderer behind a product's security SQL: roles, functions, triggers, policies and grants, each as one
 * deterministic file. The product declares the content (its roles, its helper functions, its tables' policies);
 * this module turns it into SQL, refusing anything it cannot interpolate safely. The same input always gives
 * byte-for-byte the same text, so a stale committed file is a test failure and a declaration change is a SQL diff.
 */

/** One generated file: its path (relative to the product's root) and its text. */
export interface GeneratedFile {
	readonly path: string;
	readonly sql: string;
}

/** Where the declarations live and how to regenerate, written into every file's header. */
export interface GeneratorLayout {
	/** The folder the declarations live in (`prisma/security`). */
	readonly source: string;
	/** One line telling a reader what to change and what to run. */
	readonly regenerate: string;
}

/** A table privilege a role may be granted. */
export type TablePrivilege = "SELECT" | "INSERT" | "UPDATE" | "DELETE";
/** A sequence privilege a role may be granted. */
export type SequencePrivilege = "USAGE" | "SELECT";
/** What `REVOKE ALL ON ALL … IN SCHEMA public` resets before the grants, so a removed grant is removed everywhere. */
export type ResetScope = "tables" | "sequences";

/** Privileges on named tables, optionally only on some columns. */
export interface TableGrant {
	readonly tables: readonly string[];
	readonly privileges: readonly TablePrivilege[];
	readonly columns?: readonly string[] | undefined;
}

/** One role: how it is created, and everything it is granted. */
export interface DatabaseRole {
	/** Why the role exists, in one line (a comment in the generated SQL). */
	readonly purpose: string;
	/** CREATE ROLE attributes (only on creation: an existing role is left as it is). */
	readonly attributes: string;
	/** The applying login is made a member, so it may `SET ROLE` to it. */
	readonly memberOfApplyingLogin: boolean;
	/** Privileges revoked first, so a grant removed from the declarations is removed from existing databases too. */
	readonly resetFirst: readonly ResetScope[];
	/** USAGE on the `public` schema. */
	readonly schemaUsage: boolean;
	/** Privileges on every table and sequence (`ON ALL … IN SCHEMA public`), and the defaults for new ones. */
	readonly allTables?: readonly TablePrivilege[] | undefined;
	readonly allSequences?: readonly SequencePrivilege[] | undefined;
	readonly defaultTables?: readonly TablePrivilege[] | undefined;
	readonly defaultSequences?: readonly SequencePrivilege[] | undefined;
	/** Privileges on named tables, in order. */
	readonly tableGrants?: readonly TableGrant[] | undefined;
	/** Functions it may EXECUTE, by signature (`name(argument types)`). */
	readonly executes?: readonly string[] | undefined;
}

/** The product's roles in declaration order: the order is the generated files' order. */
export interface RoleSet<TRole extends string> {
	readonly order: readonly TRole[];
	readonly roles: Readonly<Partial<Record<TRole, DatabaseRole>>>;
}

/**
 * One PostgreSQL function the security SQL defines. `definition` is the complete `CREATE OR REPLACE FUNCTION … $$;`
 * statement (and its `COMMENT ON FUNCTION`, if any); who may EXECUTE it is declared once per role.
 */
export interface SecurityFunction {
	/** The function's name, for the generated file's section heading. */
	readonly name: string;
	/** `name(argument types)`: how GRANT, REVOKE and ALTER FUNCTION name it. */
	readonly signature: string;
	/** One line: what it answers or does. */
	readonly description: string;
	/** The CREATE OR REPLACE FUNCTION statement (plus COMMENT ON FUNCTION), exactly as PostgreSQL runs it. */
	readonly definition: string;
	/** A role that owns the function (a SECURITY DEFINER function runs with its owner's rights). */
	readonly owner?: string | undefined;
	/** Revoke the built-in EXECUTE for PUBLIC: only the roles granted it may call it. */
	readonly revokeFromPublic?: boolean | undefined;
}

/** One hand-picked trigger. */
export interface SecurityTrigger {
	/** The trigger's name (unique per table). */
	readonly name: string;
	/** The table it is attached to. */
	readonly table: string;
	/** Why it exists, in one line (a comment in the generated SQL). */
	readonly purpose: string;
	/** The CREATE TRIGGER statement. */
	readonly definition: string;
}

/** The part of a policy declaration the renderer reads: its name and the role it is for (none: every role). */
export interface NamedPolicy {
	readonly name: string;
	readonly to?: string | undefined;
}

const RULE_LINE = "-- ============================================================================";
/** A policy name PostgreSQL takes without quotes. */
const PLAIN_IDENTIFIER = /^[a-z_][a-z0-9_]*$/;
/** A function signature as a role names it: `[public.]name(argument types)`. */
const SAFE_SIGNATURE = /^(?:public\.)?[a-z_][a-z0-9_]*\([a-z, ]*\)$/;

/**
 * The banner at the top of a generated file.
 *
 * **How to use:** `${fileHeader(layout, "prisma/security/roles.sql", "The roles.")}\n…`.
 * **Where to use:** the first lines of every generated security SQL file.
 * **Design:** pure, deterministic text builder (same input → same bytes).
 */
export function fileHeader(layout: GeneratorLayout, path: string, purpose: string): string {
	return [RULE_LINE, `-- ${path} — GENERATED by ${layout.source}; do not edit.`, `-- ${layout.regenerate}`, `-- ${purpose}`, RULE_LINE, ""].join("\n");
}

/**
 * A section heading inside a generated file.
 *
 * **How to use:** `[heading("orders"), …statements].join("\n")`.
 * **Where to use:** between sections of a generated SQL file.
 * **Design:** pure text builder (fixed-width rule, never negative padding).
 */
export function heading(title: string): string {
	return `-- ── ${title} ${"─".repeat(Math.max(0, RULE_LINE.length - title.length - "-- ──  ".length))}`;
}

/**
 * A policy or trigger name as SQL: bare when PostgreSQL would fold it unchanged, quoted otherwise.
 *
 * **How to use:** `` `DROP POLICY IF EXISTS ${sqlName(policy.name)} ON …` ``.
 * **Where to use:** wherever a declared name is interpolated into SQL.
 * **Design:** guard + encoder (an unsafe name is refused, never escaped).
 */
export function sqlName(name: string): string {
	const safe = checked(name, SAFE_IDENTIFIER, "name");
	return PLAIN_IDENTIFIER.test(safe) ? safe : `"${safe}"`;
}

/**
 * A function signature without its schema, for comparing grants against the defined functions.
 *
 * **Design:** private normaliser.
 */
function bareSignature(signature: string): string {
	return signature.replace(/^public\./, "");
}

/**
 * Each declared role, in the set's order, with its declaration.
 *
 * **Design:** private helper (the set's order is the output order: deterministic files).
 */
function declaredRoles<TRole extends string>(set: RoleSet<TRole>): [TRole, DatabaseRole][] {
	return set.order.flatMap((name: TRole): [TRole, DatabaseRole][] => {
		const role = set.roles[name];
		return role === undefined ? [] : [[name, role]];
	});
}

// ── roles ──────────────────────────────────────────────────────────────────

/**
 * Every role, created when missing (an existing role is left as it is), with the applying login made a member where declared.
 *
 * **How to use:** `renderRoles(layout, "prisma/security/roles.sql", ROLES)`.
 * **Where to use:** the product's security generator.
 * **Design:** pure renderer, idempotent SQL (safe to apply again).
 */
export function renderRoles<TRole extends string>(layout: GeneratorLayout, path: string, set: RoleSet<TRole>): string {
	const blocks = declaredRoles(set).map(([name, role]: [TRole, DatabaseRole]): string => {
		const lines = [
			`-- ${name}: ${role.purpose}`,
			"DO $$",
			"BEGIN",
			`  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${name}') THEN`,
			`    CREATE ROLE ${name} ${role.attributes};`,
			"  END IF;",
			"END $$;",
		];
		return [...lines, ...(role.memberOfApplyingLogin ? ["", `GRANT ${name} TO CURRENT_USER;`] : [])].join("\n");
	});
	return `${fileHeader(layout, path, "The application's PostgreSQL roles (roles.ts). Every one is NOLOGIN and NOBYPASSRLS.")}\n${blocks.join("\n\n")}\n`;
}

// ── functions ──────────────────────────────────────────────────────────────

/**
 * One function: its comment, its definition and, when declared, its owner.
 *
 * **Design:** private renderer step.
 */
function renderFunction(fn: SecurityFunction): string {
	return [`-- ${fn.name}: ${fn.description}`, fn.definition, ...(fn.owner === undefined ? [] : [`ALTER FUNCTION ${fn.signature} OWNER TO ${fn.owner};`])].join("\n");
}

/**
 * Every function, in the order given (a function may only call those before it).
 *
 * **How to use:** `renderFunctions(layout, "prisma/security/functions.sql", FUNCTIONS)`.
 * **Where to use:** the product's security generator.
 * **Design:** pure renderer (declaration order preserved).
 */
export function renderFunctions(layout: GeneratorLayout, path: string, functions: readonly SecurityFunction[]): string {
	return `${fileHeader(layout, path, "Every helper and trigger function (prisma/security/generator/functions).")}\n${functions.map(renderFunction).join("\n\n")}\n`;
}

// ── triggers ───────────────────────────────────────────────────────────────

/**
 * Every trigger, dropped and re-created; a trigger on a table the schema does not have is refused.
 *
 * **How to use:** `renderTriggers(layout, "prisma/security/triggers.sql", TRIGGERS, schemaTables)`.
 * **Where to use:** the product's security generator.
 * **Design:** pure renderer with a fail-fast schema check.
 */
export function renderTriggers(layout: GeneratorLayout, path: string, triggers: readonly SecurityTrigger[], knownTables: ReadonlySet<string>): string {
	const blocks = triggers.map((trigger: SecurityTrigger): string => {
		if (!knownTables.has(trigger.table)) {
			throw new PolicyDeclarationError(`Trigger ${trigger.name} is on an unknown table: ${trigger.table}`);
		}
		return [
			`-- ${trigger.table}.${trigger.name}: ${trigger.purpose}`,
			`DROP TRIGGER IF EXISTS ${sqlName(trigger.name)} ON public."${checkedTable(trigger.table)}";`,
			trigger.definition,
		].join("\n");
	});
	return `${fileHeader(layout, path, "The hand-picked triggers (triggers.ts); each is dropped and re-created.")}\n${blocks.join("\n\n")}\n`;
}

// ── policies ───────────────────────────────────────────────────────────────

/**
 * Refuses a policy for every command whose WITH CHECK differs from its USING. PostgreSQL never applies WITH CHECK to
 * a DELETE (nor to the rows an UPDATE selects), so such a policy lets anyone who passes the wider USING delete the
 * rows — "read X, write only as the system" written as one policy deletes as X. Declare the read as its own SELECT
 * policy and the writes as their own instead.
 *
 * **How to use:** `clausesOf: (table, policy) => assertDeleteMatchesWrite(table, policy, clausesFor(policy))`.
 * **Where to use:** the product's clause catalogue, before a policy is rendered.
 * **Design:** guard (refuses a known PostgreSQL foot-gun at generation time).
 */
export function assertDeleteMatchesWrite(table: string, policy: NamedPolicy, clauses: PolicyClauses): PolicyClauses {
	if (clauses.command === undefined && clauses.withCheck !== undefined && clauses.withCheck !== clauses.using) {
		throw new PolicyDeclarationError(
			`${table}.${policy.name}: a policy for every command must check writes exactly as it reads (DELETE uses USING alone); split the read into a SELECT policy and declare the writes separately`,
		);
	}
	return clauses;
}

/**
 * One policy as `DROP POLICY IF EXISTS` + `CREATE POLICY`, from its already-checked clauses.
 *
 * **How to use:** `renderPolicyStatement("orders", { name: "orders_tenant_read" }, clauses)`.
 * **Where to use:** inside {@link renderPolicies}, or a product's own boundary renderer.
 * **Design:** pure renderer (optional clauses omitted, never empty).
 */
export function renderPolicyStatement(table: string, policy: NamedPolicy, clauses: PolicyClauses): string {
	const { command, using, withCheck } = clauses;
	const name = sqlName(policy.name);
	const lines = [
		`DROP POLICY IF EXISTS ${name} ON public."${table}";`,
		`CREATE POLICY ${name} ON public."${table}"`,
		...(command === undefined ? [] : [`  FOR ${command}`]),
		...(policy.to === undefined ? [] : [`  TO ${policy.to}`]),
		...(using === undefined ? [] : [`  USING (${using})`]),
		...(withCheck === undefined ? [] : [`  WITH CHECK (${withCheck})`]),
	];
	return `${lines.join("\n")};`;
}

/**
 * Refuses a table that declares the same policy name twice.
 *
 * **Design:** private guard.
 */
function assertUniqueNames(table: string, policies: readonly NamedPolicy[]): void {
	const names = policies.map((policy: NamedPolicy): string => policy.name);
	const repeated = names.filter((name: string, index: number): boolean => names.indexOf(name) !== index);
	if (repeated.length > 0) {
		throw new PolicyDeclarationError(`${table} declares the policy ${repeated.join(", ")} more than once`);
	}
}

/** A policy the cleanup must keep besides the declared ones (a table's tenant boundary). */
export interface ExtraPolicy {
	readonly table: string;
	readonly name: string;
}

/**
 * Drops every policy on a listed table that the list no longer declares — a renamed or removed policy would otherwise
 * live on in every database that ever had it. Runs last, in the same transaction.
 *
 * Fails closed: unless the applying session turned `dropsSetting` on, finding one aborts the apply and names them all,
 * so a policy someone added by hand is never removed silently.
 *
 * **How to use:** `renderStalePolicyCleanup(TABLE_POLICIES, boundaries, "app.allow_policy_drops")`.
 * **Where to use:** the end of the policies file ({@link renderPolicies} appends it).
 * **Design:** fail-closed reconciliation (declarations are the source of truth; drops need an explicit opt-in).
 */
export function renderStalePolicyCleanup(tables: Readonly<Record<string, readonly NamedPolicy[]>>, extra: readonly ExtraPolicy[], dropsSetting: string): string {
	const declared = [
		...Object.entries(tables).flatMap(([table, policies]: [string, readonly NamedPolicy[]]): string[] =>
			policies.map((policy: NamedPolicy): string => `('${table}', '${policy.name}')`),
		),
		...extra.map((policy: ExtraPolicy): string => `('${policy.table}', '${policy.name}')`),
	].join(",\n      ");
	const listed = Object.keys(tables)
		.map((table: string): string => `'${table}'`)
		.join(", ");
	return [
		heading("Policies no longer declared"),
		"-- A policy on a listed table that table-policies.ts does not declare (renamed or removed) is dropped,",
		`-- only when the session allows it (${dropsSetting} = 'on'); otherwise the apply fails and names them.`,
		"DO $$",
		"DECLARE",
		"  stale record;",
		"  undeclared text[] := ARRAY[]::text[];",
		"BEGIN",
		"  FOR stale IN",
		"    SELECT p.tablename, p.policyname FROM pg_catalog.pg_policies p",
		"    WHERE p.schemaname = 'public'",
		`      AND p.tablename = ANY (ARRAY[${listed}])`,
		"      AND (p.tablename::text, p.policyname::text) NOT IN (VALUES",
		`      ${declared}`,
		"    )",
		"    ORDER BY p.tablename, p.policyname",
		"  LOOP",
		"    undeclared := undeclared || format('%s on %s', stale.policyname, stale.tablename);",
		"  END LOOP;",
		`  IF cardinality(undeclared) > 0 AND coalesce(current_setting('${dropsSetting}', true), '') <> 'on' THEN`,
		"    RAISE EXCEPTION 'Undeclared policies would be dropped: %. Declare them in table-policies.ts, or re-run db:apply-security with --allow-policy-drops', array_to_string(undeclared, ', ');",
		"  END IF;",
		"  FOR stale IN",
		"    SELECT p.tablename, p.policyname FROM pg_catalog.pg_policies p",
		"    WHERE p.schemaname = 'public'",
		`      AND p.tablename = ANY (ARRAY[${listed}])`,
		"      AND (p.tablename::text, p.policyname::text) NOT IN (VALUES",
		`      ${declared}`,
		"    )",
		"  LOOP",
		"    RAISE NOTICE 'Dropping undeclared policy % on %', stale.policyname, stale.tablename;",
		"    EXECUTE format('DROP POLICY %I ON public.%I', stale.policyname, stale.tablename);",
		"  END LOOP;",
		"END $$;",
	].join("\n");
}

/** What {@link renderPolicies} renders, and how. */
export interface PolicyFileInputs<TPolicy extends NamedPolicy> {
	readonly layout: GeneratorLayout;
	readonly path: string;
	readonly tables: Readonly<Record<string, readonly TPolicy[]>>;
	readonly knownTables: ReadonlySet<string>;
	/** A declared policy's clauses (the product's rule catalogue), checked by the product. */
	readonly clausesOf: (table: string, policy: TPolicy) => PolicyClauses;
	/** Each table's tenant boundary (or none), rendered after its own policies and kept by the cleanup. */
	readonly boundaries: readonly ExtraPolicy[];
	readonly renderBoundary: (table: string) => string | undefined;
	/** The session setting that lets the cleanup drop undeclared policies. */
	readonly dropsSetting: string;
}

/**
 * RLS enabled and forced on every listed table, each policy, each table's boundary, then the stale-policy cleanup.
 *
 * **How to use:** `renderPolicies({ layout, path, tables, knownTables, clausesOf, boundaries, renderBoundary, dropsSetting })`.
 * **Where to use:** the product's security generator.
 * **Design:** pure renderer; product-specific parts arrive as callbacks (Strategy, Dependency Inversion).
 */
export function renderPolicies<TPolicy extends NamedPolicy>(inputs: PolicyFileInputs<TPolicy>): string {
	for (const boundary of inputs.boundaries) {
		if (!Object.hasOwn(inputs.tables, boundary.table)) {
			throw new PolicyDeclarationError(`tenant-boundaries.ts names a table table-policies.ts does not list: ${boundary.table}`);
		}
	}
	const blocks = Object.entries(inputs.tables).map(([table, policies]: [string, readonly TPolicy[]]): string => {
		checkedTable(table);
		if (!inputs.knownTables.has(table)) {
			throw new PolicyDeclarationError(`table-policies.ts names a table the Prisma schema does not have: ${table}`);
		}
		assertUniqueNames(table, policies);
		const statements = policies.map((policy: TPolicy): string => renderPolicyStatement(table, policy, inputs.clausesOf(table, policy)));
		const boundary = inputs.renderBoundary(table);
		return [
			heading(table),
			`ALTER TABLE public."${table}" ENABLE ROW LEVEL SECURITY;`,
			`ALTER TABLE public."${table}" FORCE ROW LEVEL SECURITY;`,
			...statements,
			...(boundary === undefined ? [] : [boundary]),
		].join("\n");
	});
	const purpose = "RLS enabled and forced on every table, every policy (table-policies.ts) and each tenant boundary (tenant-boundaries.ts).";
	return `${fileHeader(inputs.layout, inputs.path, purpose)}\n${[...blocks, renderStalePolicyCleanup(inputs.tables, inputs.boundaries, inputs.dropsSetting)].join("\n\n")}\n`;
}

// ── grants ─────────────────────────────────────────────────────────────────

/**
 * The tables as quoted SQL names; a table the schema does not have is refused.
 *
 * **Design:** private guard + encoder.
 */
function quotedTables(tables: readonly string[], knownTables: ReadonlySet<string>): string {
	return tables
		.map((table: string): string => {
			if (!knownTables.has(table)) {
				throw new PolicyDeclarationError(`roles.ts grants on a table the Prisma schema does not have: ${table}`);
			}
			return `public."${checkedTable(table)}"`;
		})
		.join(", ");
}

/**
 * One `GRANT … ON TABLE` statement, optionally column-limited.
 *
 * **Design:** private renderer step.
 */
function renderTableGrant(role: string, grant: TableGrant, knownTables: ReadonlySet<string>): string {
	const columns = grant.columns === undefined ? "" : ` (${grant.columns.map((column: string): string => checked(column, SAFE_IDENTIFIER, "column")).join(", ")})`;
	return `GRANT ${grant.privileges.join(", ")}${columns} ON TABLE ${quotedTables(grant.tables, knownTables)} TO ${role};`;
}

/**
 * The `REVOKE ALL` that resets one scope before the grants.
 *
 * **Design:** private renderer step.
 */
function resetStatement(role: string, scope: ResetScope): string {
	return `REVOKE ALL ON ALL ${scope === "tables" ? "TABLES" : "SEQUENCES"} IN SCHEMA public FROM ${role};`;
}

/**
 * One role's grant section; an EXECUTE on a function the generator does not define is refused.
 *
 * **Design:** private renderer step with a fail-fast cross-check.
 */
function renderRoleGrants(name: string, role: DatabaseRole, knownTables: ReadonlySet<string>, defined: ReadonlySet<string>): string {
	const executes = (role.executes ?? []).map((signature: string): string => {
		checked(signature, SAFE_SIGNATURE, "function signature");
		if (!defined.has(bareSignature(signature))) {
			throw new PolicyDeclarationError(`roles.ts lets ${name} execute a function the generator does not define: ${signature}`);
		}
		return `GRANT EXECUTE ON FUNCTION ${signature} TO ${name};`;
	});
	return [
		heading(name),
		...role.resetFirst.map((scope: ResetScope): string => resetStatement(name, scope)),
		...(role.schemaUsage ? [`GRANT USAGE ON SCHEMA public TO ${name};`] : []),
		...(role.allTables === undefined ? [] : [`GRANT ${role.allTables.join(", ")} ON ALL TABLES IN SCHEMA public TO ${name};`]),
		...(role.allSequences === undefined ? [] : [`GRANT ${role.allSequences.join(", ")} ON ALL SEQUENCES IN SCHEMA public TO ${name};`]),
		...(role.defaultTables === undefined ? [] : [`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ${role.defaultTables.join(", ")} ON TABLES TO ${name};`]),
		...(role.defaultSequences === undefined ? [] : [`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ${role.defaultSequences.join(", ")} ON SEQUENCES TO ${name};`]),
		...(role.tableGrants ?? []).map((grant: TableGrant): string => renderTableGrant(name, grant, knownTables)),
		...executes,
	].join("\n");
}

/**
 * Each role's privileges, after revoking PUBLIC's EXECUTE on the functions only granted roles may call.
 *
 * **How to use:** `renderGrants(layout, "prisma/security/grants.sql", ROLES, FUNCTIONS, schemaTables)`.
 * **Where to use:** the product's security generator.
 * **Design:** pure renderer (least privilege: reset first, then grant exactly what is declared).
 */
export function renderGrants<TRole extends string>(
	layout: GeneratorLayout,
	path: string,
	set: RoleSet<TRole>,
	functions: readonly SecurityFunction[],
	knownTables: ReadonlySet<string>,
): string {
	const defined = new Set(functions.map((fn: SecurityFunction): string => bareSignature(fn.signature)));
	const publicRevokes = functions
		.filter((fn: SecurityFunction): boolean => fn.revokeFromPublic === true)
		.map((fn: SecurityFunction): string => `REVOKE ALL ON FUNCTION ${fn.signature} FROM PUBLIC;`);
	const blocks = [
		[heading("Functions only granted roles may call"), ...publicRevokes].join("\n"),
		...declaredRoles(set).map(([name, role]: [TRole, DatabaseRole]): string => renderRoleGrants(name, role, knownTables, defined)),
	];
	return `${fileHeader(layout, path, "Each role's privileges (roles.ts). apply.ts appends the REVOKEs of withheld-privileges.ts here.")}\n${blocks.join("\n\n")}\n`;
}
