// ============================================
// domain/access/access-request.ts — the question and the answer (ADR 067)
// ============================================
// `@kit/authorization`'s request and decision, bound to this product's permission vocabulary, plus this product's
// share levels and ownership actions.

import type { PermissionAction, PermissionPair, PermissionResource, ShareLevel } from "@workspace/shared";

import type { AccessRequest as KitAccessRequest, AccessTarget as KitAccessTarget } from "@kit/authorization";

export { AllowPathNameSchema, DENIED, type AccessDecision, type AllowPathName } from "@kit/authorization";

/** The record a check is about. `locationId` is the record's store, when it has one. */
export type AccessTarget = KitAccessTarget<PermissionResource>;

/** "May `userId` do `permission` (inside `tenantId`, on `target`)?" */
export type AccessRequest = KitAccessRequest<PermissionResource, PermissionAction>;

/** The actions a per-record share level gives: VIEW reads, EDIT reads and updates. */
export const SHARE_LEVEL_ACTIONS: Readonly<Record<ShareLevel, readonly PermissionPair["action"][]>> = {
	VIEW: ["READ"],
	EDIT: ["READ", "UPDATE"],
};

/** The only actions ownership satisfies, and only on the owned record (ADR 067). */
export const OWNERSHIP_ACTIONS: readonly PermissionPair["action"][] = ["READ", "UPDATE"];
