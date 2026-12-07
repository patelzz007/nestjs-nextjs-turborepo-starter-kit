// ============================================
// domain/access/allow-paths.ts — the four ways a request can be allowed (ADR 067)
// ============================================
// `@kit/authorization`'s strategies, bound to this product's vocabulary: its share levels and its ownership actions.
// The decider holds a list of them and never knows which is which (Open/Closed: a fifth path is a new class).

import type { PermissionAction, PermissionResource, ShareLevel } from "@workspace/shared";

import {
	GrantAllowPath as KitGrantAllowPath,
	OwnershipAllowPath as KitOwnershipAllowPath,
	RoleAllowPath as KitRoleAllowPath,
	ShareAllowPath as KitShareAllowPath,
	type AllowPath as KitAllowPath,
	type RecordOwnership as KitRecordOwnership,
} from "@kit/authorization";

import { OWNERSHIP_ACTIONS, SHARE_LEVEL_ACTIONS } from "./access-request";

/** One way a request can be allowed. */
export type AllowPath = KitAllowPath<PermissionResource, PermissionAction, ShareLevel>;

/** Who owns a record (`null`: no such record, or the type has no owner). Read from the database, never the request. */
export type RecordOwnership = KitRecordOwnership<PermissionResource>;

/** The role's permissions, inside the member's stores. */
export class RoleAllowPath extends KitRoleAllowPath<PermissionResource, PermissionAction, ShareLevel> {}

/** An extra permission, unexpired at `now`, within the grant's store and the member's stores. */
export class GrantAllowPath extends KitGrantAllowPath<PermissionResource, PermissionAction, ShareLevel> {}

/** One record shared with the member: VIEW reads it, EDIT reads and updates it — nothing else, nowhere else. */
export class ShareAllowPath extends KitShareAllowPath<PermissionResource, PermissionAction, ShareLevel> {
	public constructor() {
		super(SHARE_LEVEL_ACTIONS);
	}
}

/** The owner of a record may read and update THAT record — never delete it, never another record (ADR 067). */
export class OwnershipAllowPath extends KitOwnershipAllowPath<PermissionResource, PermissionAction, ShareLevel> {
	public constructor(ownership: RecordOwnership) {
		super(ownership, OWNERSHIP_ACTIONS);
	}
}
