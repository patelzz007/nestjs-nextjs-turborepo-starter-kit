import { checked, SAFE_IDENTIFIER } from "./checked";
import { PolicyDeclarationError, systemBypass } from "./policy-clauses";

/**
 * The RESTRICTIVE tenant boundary of each tenant table. PostgreSQL ORs permissive policies and ANDs restrictive
 * ones, so no permissive rule (today's, or one written tomorrow that forgets its tenant check) can return or write
 * another tenant's row while a tenant is bound.
 *
 * Rendered after the table's permissive policies, for the product's request role only: dedicated roles (retention,
 * erasure, analytics, backups) work across tenants by design and are held by their own narrow policies. Each call is
 * wrapped in `(SELECT …)` so PostgreSQL runs it once per statement as an InitPlan: a row then costs one comparison
 * against its indexed tenant column.
 *
 * The modes, as SQL (bypass = the table's system-operation bypass, current = the bound tenant):
 *
 * | Mode | A row passes when |
 * |---|---|
 * | `bound` | bypass, or no tenant is bound, or its tenant is the bound one |
 * | `boundOrPlatform` | as `bound`, or the row has no tenant (a platform-wide row) |
 * | `bindingRequired` | bypass, or a tenant is bound and it is the row's |
 * | `bindingRequiredOrPlatform` | as `bindingRequired`, or the row has no tenant |
 */

/** How strictly a table's rows are held to the bound tenant. */
export type TenantBoundaryMode = "bound" | "boundOrPlatform" | "bindingRequired" | "bindingRequiredOrPlatform";

/** A table's declaration: the derived mode, an override with its reason, or an exemption with its reason. */
export type TenantBoundary = "derived" | { readonly mode: TenantBoundaryMode; readonly reason: string } | { readonly exempt: string };

/** A table whose tenant is held in a column other than `tenantId` (a tenants table: its `id`). */
export interface ColumnTenantBoundaryDeclaration {
	readonly column: string;
	readonly mode: TenantBoundaryMode;
	readonly reason: string;
}

/** The tenant column a `"derived"` or overridden declaration uses. */
export const TENANT_COLUMN = "tenantId";

/** The bound tenant, evaluated once per statement. */
const CURRENT_TENANT = "(SELECT app_current_tenant_id())";

/** One table's boundary, ready to render. */
export interface ResolvedTenantBoundary {
	readonly table: string;
	readonly column: string;
	readonly mode: TenantBoundaryMode;
	/** Why the mode is not the derived one; `null` when it is derived. */
	readonly overrideReason: string | null;
}

/** A table that has no boundary, with the written reason. */
export interface TenantBoundaryExemption {
	readonly table: string;
	readonly reason: string;
}

/** Every boundary and every exemption, as the generator and the tests read them. */
export interface TenantBoundaryPlan {
	readonly boundaries: readonly ResolvedTenantBoundary[];
	readonly exemptions: readonly TenantBoundaryExemption[];
}

/**
 * Who a rule can admit when no tenant is bound:
 *
 * - `anyone` / `owner`: the public, or the row's own person (a customer, a sharer, an author): these legitimately
 *   read with no tenant bound, so their table keeps `bound`.
 * - `trigger`: a trigger, which fires in whatever session made the change, bound or not: treated like `anyone`.
 * - `member`: a member, by membership or permission. Unbound, a member's permitted tenants are every tenant they
 *   belong to at once, which is the door `bindingRequired` closes.
 * - `apiKey`: an API key session, which is always bound to the key's tenant.
 * - `system`: an allowlisted system operation (its bypass passes every boundary).
 * - `dedicatedRole`: a policy for another role; the boundary is the request role's only.
 */
export type UnboundAdmission = "anyone" | "owner" | "trigger" | "member" | "apiKey" | "system" | "dedicatedRole";

/** The part of a policy declaration the boundary reads: its rule, and the role it is for (none: every role). */
export interface BoundaryPolicy<TRule extends string> {
	readonly rule: TRule;
	readonly to?: string | undefined;
}

/** The product's side of the boundary: its request role, its policy names and each rule's unbound admission. */
export interface TenantBoundaryOptions<TRule extends string> {
	/** The role a boundary applies to: every request and system operation of the product runs as it. */
	readonly role: string;
	/** The boundary policy's name for a table. */
	readonly policyName: (table: string) => string;
	/** Every rule's answer. A `Record`, so a new rule does not compile until someone decides it. */
	readonly admission: Readonly<Record<TRule, UnboundAdmission>>;
}

/** The kinds that legitimately reach a table with no tenant bound. */
const ADMITS_UNBOUND_NON_MEMBERS: ReadonlySet<UnboundAdmission> = new Set<UnboundAdmission>(["anyone", "owner", "trigger"]);

/**
 * The mode a table's own rules imply. A table only members, API keys and system operations reach requires a bound
 * tenant; one with any public, owner or trigger path keeps `bound`. A table whose rows may have no tenant lets those
 * platform-wide rows through either way.
 *
 * **How to use:** `derivedTenantBoundaryMode(TABLE_POLICIES.Order, false, options)`.
 * **Where to use:** {@link planTenantBoundaries}; tests that pin a table's mode.
 * **Design:** pure decision function driven by each rule's declared admission (data-driven, exhaustive by `Record`).
 */
export function derivedTenantBoundaryMode<TRule extends string>(
	policies: readonly BoundaryPolicy<TRule>[],
	hasPlatformRows: boolean,
	options: TenantBoundaryOptions<TRule>,
): TenantBoundaryMode {
	const admitsUnbound = policies
		.filter((policy: BoundaryPolicy<TRule>): boolean => policy.to === undefined || policy.to === options.role)
		.some((policy: BoundaryPolicy<TRule>): boolean => ADMITS_UNBOUND_NON_MEMBERS.has(options.admission[policy.rule]));
	if (admitsUnbound) {
		return hasPlatformRows ? "boundOrPlatform" : "bound";
	}
	return hasPlatformRows ? "bindingRequiredOrPlatform" : "bindingRequired";
}

/**
 * The SQL condition a row must meet under `mode`.
 *
 * **How to use:** `tenantBoundaryCondition("Order", "tenantId", "bindingRequired")`.
 * **Where to use:** the boundary renderer and the security manifest.
 * **Design:** pure SQL builder (exhaustive `switch` over the mode union).
 */
export function tenantBoundaryCondition(table: string, column: string, mode: TenantBoundaryMode): string {
	const tenantColumn = `"${checked(column, SAFE_IDENTIFIER, "tenant column")}"`;
	const bypass = systemBypass(table);
	switch (mode) {
		case "bound":
			return `${bypass} OR ${CURRENT_TENANT} IS NULL OR ${tenantColumn} = ${CURRENT_TENANT}`;
		case "boundOrPlatform":
			return `${bypass} OR ${CURRENT_TENANT} IS NULL OR ${tenantColumn} IS NULL OR ${tenantColumn} = ${CURRENT_TENANT}`;
		case "bindingRequired":
			return `${bypass} OR (${CURRENT_TENANT} IS NOT NULL AND ${tenantColumn} = ${CURRENT_TENANT})`;
		case "bindingRequiredOrPlatform":
			return `${bypass} OR ${tenantColumn} IS NULL OR (${CURRENT_TENANT} IS NOT NULL AND ${tenantColumn} = ${CURRENT_TENANT})`;
	}
}

/**
 * The boundary as `DROP POLICY` + `CREATE POLICY … AS RESTRICTIVE`, idempotent like every other policy.
 *
 * **How to use:** `renderBoundary: (table) => boundaryOf(table) && renderTenantBoundary(boundaryOf(table), options)`.
 * **Where to use:** the `renderBoundary` callback of `renderPolicies`.
 * **Design:** pure renderer (defence in depth: RESTRICTIVE ANDs with every permissive rule).
 */
export function renderTenantBoundary<TRule extends string>(boundary: ResolvedTenantBoundary, options: TenantBoundaryOptions<TRule>): string {
	const name = options.policyName(boundary.table);
	const condition = tenantBoundaryCondition(boundary.table, boundary.column, boundary.mode);
	const reason = boundary.overrideReason === null ? [] : [`-- ${boundary.mode}, not the derived mode: ${boundary.overrideReason}`];
	return [
		...reason,
		`DROP POLICY IF EXISTS ${name} ON public."${boundary.table}";`,
		`CREATE POLICY ${name} ON public."${boundary.table}"`,
		"  AS RESTRICTIVE",
		"  FOR ALL",
		`  TO ${options.role}`,
		`  USING (${condition})`,
		`  WITH CHECK (${condition});`,
	].join("\n");
}

/**
 * `reason`, when it is written; an empty one is refused.
 *
 * **Design:** private guard (every exception to the derived mode is justified in writing).
 */
function requireReason(table: string, reason: string, what: string): string {
	if (reason.trim().length === 0) {
		throw new PolicyDeclarationError(`tenant-boundaries.ts: ${table}'s ${what} needs a written reason`);
	}
	return reason;
}

/**
 * One table's declaration resolved into a boundary or an exemption.
 *
 * **Design:** private resolver over the declaration union.
 */
function resolveOne<TRule extends string>(
	table: string,
	declared: TenantBoundary,
	policies: readonly BoundaryPolicy<TRule>[],
	hasPlatformRows: boolean,
	options: TenantBoundaryOptions<TRule>,
): ResolvedTenantBoundary | TenantBoundaryExemption {
	if (declared === "derived") {
		return { table, column: TENANT_COLUMN, mode: derivedTenantBoundaryMode(policies, hasPlatformRows, options), overrideReason: null };
	}
	if ("exempt" in declared) {
		return { table, reason: requireReason(table, declared.exempt, "exemption") };
	}
	return { table, column: TENANT_COLUMN, mode: declared.mode, overrideReason: requireReason(table, declared.reason, "override") };
}

/** What {@link planTenantBoundaries} plans from: the declarations, each table's policies and its platform rows. */
export interface TenantBoundaryDeclarations<TRule extends string> {
	readonly tablePolicies: Readonly<Record<string, readonly BoundaryPolicy<TRule>[]>>;
	readonly platformRowTables: ReadonlySet<string>;
	readonly declarations: Readonly<Record<string, TenantBoundary>>;
	readonly columnBoundaries: Readonly<Record<string, ColumnTenantBoundaryDeclaration>>;
}

/**
 * Each tenant table's boundary (or exemption), from the declarations and the table's own policies.
 *
 * **How to use:** `const plan = planTenantBoundaries({ tablePolicies, platformRowTables, declarations, columnBoundaries }, options)`.
 * **Where to use:** the product's security generator, its manifest and its tests.
 * **Design:** pure planner (resolve once, render and check from the same plan).
 */
export function planTenantBoundaries<TRule extends string>(inputs: TenantBoundaryDeclarations<TRule>, options: TenantBoundaryOptions<TRule>): TenantBoundaryPlan {
	const boundaries: ResolvedTenantBoundary[] = [];
	const exemptions: TenantBoundaryExemption[] = [];
	for (const [table, declared] of Object.entries(inputs.declarations)) {
		const resolved = resolveOne(table, declared, inputs.tablePolicies[table] ?? [], inputs.platformRowTables.has(table), options);
		if ("reason" in resolved) {
			exemptions.push(resolved);
		} else {
			boundaries.push(resolved);
		}
	}
	for (const [table, { column, mode, reason }] of Object.entries(inputs.columnBoundaries)) {
		boundaries.push({ table, column, mode, overrideReason: requireReason(table, reason, "tenant column") });
	}
	return { boundaries, exemptions };
}
