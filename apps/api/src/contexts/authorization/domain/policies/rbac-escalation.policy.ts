import {
	distinctPermissionPairs as kitDistinctPermissionPairs,
	RbacEscalationPolicy,
	type RbacActor,
	type RbacPermissionPair,
	type RbacTargetAccount,
} from "@kit/authorization";

import { AccessDeniedError } from "../errors/authorization.errors";

export type { RbacActor, RbacPermissionPair, RbacTargetAccount } from "@kit/authorization";

/**
 * Privilege-escalation rules for authorization administration (spec §68, §69) — `@kit/authorization`'s policy, every
 * refusal this product's `PERMISSION_DENIED` (the response never says which rule failed). Platform SuperAdmins are
 * exempt: they already hold everything.
 *
 * 1. **No self-escalation.** 2. **Subset rule** (GLOBAL reach). 3. **SuperAdmin accounts** only by a SuperAdmin.
 */
const ESCALATION: RbacEscalationPolicy = new RbacEscalationPolicy((): Error => new AccessDeniedError());

/** Whether the actor's changes need the reach checks (everyone but a SuperAdmin). */
export function needsReachCheck(actor: RbacActor): boolean {
	return ESCALATION.needsReachCheck(actor);
}

/** Rule 1: an actor never changes its own assignments. */
export function assertNotSelf(actor: RbacActor, targetUserId: string): void {
	ESCALATION.assertNotSelf(actor, targetUserId);
}

/** Rule 3: a non-SuperAdmin never changes a SuperAdmin account. */
export function assertCanManageAccount(actor: RbacActor, target: RbacTargetAccount): void {
	ESCALATION.assertCanManageAccount(actor, target);
}

/** Rule 1 for role edits: `heldRoleLineage` is every role the actor holds, deleted and inactive ones included. */
export function assertNotHoldingRole(actor: RbacActor, heldRoleLineage: ReadonlySet<string>, roleId: string): void {
	ESCALATION.assertNotHoldingRole(actor, heldRoleLineage, roleId);
}

/** The distinct pairs of `required`, keyed `ACTION:RESOURCE` (the reach check asks the kernel once per pair). */
export function distinctPermissionPairs(required: readonly RbacPermissionPair[]): RbacPermissionPair[] {
	return kitDistinctPermissionPairs(required);
}

/** Rule 2: every pair in `required` must be in `heldGlobally` (the keys the actor holds with GLOBAL reach). */
export function assertHoldsEveryPermission(actor: RbacActor, required: readonly RbacPermissionPair[], heldGlobally: ReadonlySet<string>): void {
	ESCALATION.assertHoldsEveryPermission(actor, required, heldGlobally);
}
