import { permissionKeyOf } from "../access/access-model";

// ── Policies of authorization administration ─────────────────────────────────────────────────────
// Pure rules over plain data. Each refusal is the product's own error, made by a factory the policy is given, so the
// envelope and code stay the product's (DIP) while the rule lives here once.

/** The authenticated administrator performing an authorization-management change. */
export interface RbacActor {
	readonly userId: string;
	readonly isSuperAdmin: boolean;
}

/** The account a user-level RBAC change targets. */
export interface RbacTargetAccount {
	readonly userId: string;
	readonly isSuperAdmin: boolean;
}

/** An `ACTION:RESOURCE` pair a change hands out or takes away. */
export interface RbacPermissionPair {
	readonly action: string;
	readonly resource: string;
}

/**
 * Privilege-escalation rules for authorization administration. Platform SuperAdmins are exempt: they already hold
 * everything.
 *
 * 1. **No self-escalation.** An actor cannot change their own assignments, nor edit a role they hold.
 * 2. **Subset rule.** An actor can only grant, assign, restore, remove or make inheritable permissions they hold with
 *    GLOBAL reach. Removal counts: a lesser administrator cannot strip what it could not have handed out.
 * 3. **SuperAdmin accounts.** Only a SuperAdmin changes a SuperAdmin's RBAC state.
 *
 * Every refusal is the same error from `deny()`: the response never says which rule failed.
 *
 * **How to use:** `const ESCALATION = new RbacEscalationPolicy(() => new AccessDeniedError())`, then
 * `ESCALATION.assertNotSelf(actor, targetUserId)` and the others before writing.
 * **Where to use:** every RBAC mutation (roles, assignments, direct permissions).
 * **Design:** Policy object (SRP: one rule set); the refusal is injected (DIP).
 */
export class RbacEscalationPolicy {
	/**
	 * Binds the policy to the product's refusal.
	 *
	 * **How to use:** `new RbacEscalationPolicy(deny)`.
	 * **Where to use:** once per product.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(private readonly _deny: () => Error) {}

	/**
	 * Whether the actor's changes need the reach checks (everyone but a SuperAdmin).
	 *
	 * **How to use:** `policy.needsReachCheck(actor)` before loading the actor's held permissions.
	 * **Where to use:** RBAC mutation guards.
	 * **Design:** Query method.
	 */
	public needsReachCheck(actor: RbacActor): boolean {
		return !actor.isSuperAdmin;
	}

	/**
	 * Rule 1: an actor never changes its own assignments.
	 *
	 * **How to use:** `policy.assertNotSelf(actor, targetUserId)`.
	 * **Where to use:** user-level RBAC changes.
	 * **Design:** Guard clause.
	 */
	public assertNotSelf(actor: RbacActor, targetUserId: string): void {
		if (this.needsReachCheck(actor) && actor.userId === targetUserId) {
			throw this._deny();
		}
	}

	/**
	 * Rule 3: a non-SuperAdmin never changes a SuperAdmin account.
	 *
	 * **How to use:** `policy.assertCanManageAccount(actor, target)`.
	 * **Where to use:** user-level RBAC changes.
	 * **Design:** Guard clause.
	 */
	public assertCanManageAccount(actor: RbacActor, target: RbacTargetAccount): void {
		if (this.needsReachCheck(actor) && target.isSuperAdmin) {
			throw this._deny();
		}
	}

	/**
	 * Rule 1 for role edits: `heldRoleLineage` is every role the actor holds, deleted and inactive ones included (a
	 * restore or re-activation can bring any of them back).
	 *
	 * **How to use:** `policy.assertNotHoldingRole(actor, lineage, roleId)`.
	 * **Where to use:** role edits.
	 * **Design:** Guard clause.
	 */
	public assertNotHoldingRole(actor: RbacActor, heldRoleLineage: ReadonlySet<string>, roleId: string): void {
		if (this.needsReachCheck(actor) && heldRoleLineage.has(roleId)) {
			throw this._deny();
		}
	}

	/**
	 * Rule 2: every pair in `required` must be in `heldGlobally` (the `ACTION:RESOURCE` keys the actor holds with GLOBAL
	 * reach — no tenant, no resource).
	 *
	 * **How to use:** `policy.assertHoldsEveryPermission(actor, required, heldGlobally)`.
	 * **Where to use:** grants, assignments, removals.
	 * **Design:** Guard clause.
	 */
	public assertHoldsEveryPermission(actor: RbacActor, required: readonly RbacPermissionPair[], heldGlobally: ReadonlySet<string>): void {
		if (!this.needsReachCheck(actor)) {
			return;
		}
		if (required.some((pair: RbacPermissionPair): boolean => !heldGlobally.has(permissionKeyOf(pair)))) {
			throw this._deny();
		}
	}
}

/**
 * The distinct pairs of `required`, keyed `ACTION:RESOURCE` (a reach check asks once per pair).
 *
 * **How to use:** `distinctPermissionPairs(pairs)`.
 * **Where to use:** before checking reach.
 * **Design:** Pure function (SRP).
 */
export function distinctPermissionPairs<TPair extends RbacPermissionPair>(required: readonly TPair[]): TPair[] {
	const unique = new Map<string, TPair>();
	for (const pair of required) {
		unique.set(permissionKeyOf(pair), pair);
	}
	return [...unique.values()];
}

/** Two roles one user may not hold together, and why. */
export interface SeparationOfDutyRule {
	readonly roleA: string;
	readonly roleB: string;
	readonly reason: string;
}

/**
 * Separation of duties: the role pairs no one may hold at once.
 *
 * **How to use:** `new SeparationOfDutiesPolicy(rules, (violations) => new SeparationOfDutyViolationError(violations))`,
 * then `policy.assert(effectiveRoleNames)`.
 * **Where to use:** role assignment.
 * **Design:** Policy object; the rules are data (OCP), the refusal injected (DIP).
 */
export class SeparationOfDutiesPolicy {
	/**
	 * Binds the policy to the product's rules and refusal.
	 *
	 * **How to use:** `new SeparationOfDutiesPolicy(rules, refuse)`.
	 * **Where to use:** once per product.
	 * **Design:** Constructor injection.
	 */
	public constructor(
		private readonly _rules: readonly SeparationOfDutyRule[],
		private readonly _refuse: (violations: readonly string[]) => Error,
	) {}

	/**
	 * The rules violated by holding every role in `effectiveRoleNames` (the user's live, active roles) at once.
	 *
	 * **How to use:** `policy.violations(roleNames)`.
	 * **Where to use:** previews and the assertion below.
	 * **Design:** Query method.
	 */
	public violations(effectiveRoleNames: ReadonlySet<string>, rules: readonly SeparationOfDutyRule[] = this._rules): SeparationOfDutyRule[] {
		return rules.filter((rule: SeparationOfDutyRule): boolean => effectiveRoleNames.has(rule.roleA) && effectiveRoleNames.has(rule.roleB));
	}

	/**
	 * Refuses a role set that violates any rule, naming every violation.
	 *
	 * **How to use:** `policy.assert(roleNames)`.
	 * **Where to use:** after computing the roles a change would leave.
	 * **Design:** Guard clause.
	 */
	public assert(effectiveRoleNames: ReadonlySet<string>, rules: readonly SeparationOfDutyRule[] = this._rules): void {
		const violations = this.violations(effectiveRoleNames, rules);
		if (violations.length > 0) {
			throw this._refuse(violations.map((rule: SeparationOfDutyRule): string => `"${rule.roleA}" conflicts with "${rule.roleB}": ${rule.reason}`));
		}
	}
}

/** A last-holder-protected role and how many active users still hold it directly. */
export interface ProtectedRoleHolders {
	readonly roleId: string;
	readonly roleName: string;
	readonly activeHolders: number;
}

/**
 * After removing `removedRoleIds` from someone, every protected role among them must still have an active holder. The
 * counts are read after the write, inside the product's RBAC lock, so no concurrent change can remove the last other
 * holder in between.
 *
 * **How to use:** `assertProtectedRolesKeepAHolder(removed, counts, (roleName) => new ProtectedRoleWithoutHolderError(roleName))`.
 * **Where to use:** role removals and account deactivation.
 * **Design:** Pure guard over data; the refusal is injected (DIP).
 */
export function assertProtectedRolesKeepAHolder(
	removedRoleIds: readonly string[],
	protectedRoles: readonly ProtectedRoleHolders[],
	refuse: (roleName: string) => Error,
): void {
	const orphaned = protectedRoles.find((role: ProtectedRoleHolders): boolean => removedRoleIds.includes(role.roleId) && role.activeHolders === 0);
	if (orphaned !== undefined) {
		throw refuse(orphaned.roleName);
	}
}

/** The grants that decide who holds one permission, each a list of user ids. */
export interface PermissionHolderGrants {
	/** Holders of a role (directly or as a location role) that confers the permission. */
	readonly roleHolders: readonly string[];
	/** Users with a live, unexpired direct ALLOW override of it. */
	readonly directAllow: readonly string[];
	/** Users with a live, unexpired direct DENY override of it: a deny beats every allow. */
	readonly directDeny: readonly string[];
	/** Active SuperAdmins: they hold every platform permission and no override takes it away. */
	readonly superAdmins: readonly string[];
	/** The accounts that may hold anything at all (live and active); everyone else is dropped. */
	readonly activeUsers: readonly string[];
}

/**
 * The holders of one permission, each once, in a stable order (SuperAdmins first, then by grant): a direct deny beats
 * every allow except a SuperAdmin's, and inactive accounts are dropped.
 *
 * **How to use:** `resolvePermissionHolders(grants)`.
 * **Where to use:** "who can approve this?" lists and notifications.
 * **Design:** Pure function (SRP).
 */
export function resolvePermissionHolders(grants: PermissionHolderGrants): readonly string[] {
	const active = new Set<string>(grants.activeUsers);
	const denied = new Set<string>(grants.directDeny);
	const granted = [...grants.roleHolders, ...grants.directAllow].filter((userId: string): boolean => !denied.has(userId));
	return [...new Set<string>([...grants.superAdmins, ...granted])].filter((userId: string): boolean => active.has(userId));
}
