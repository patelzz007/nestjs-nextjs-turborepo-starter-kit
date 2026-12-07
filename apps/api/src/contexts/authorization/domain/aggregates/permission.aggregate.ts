import {
	PermissionActionSchema,
	PermissionResourceSchema,
	PermissionScopeSchema,
	type EpochMs,
	type PermissionAction,
	type PermissionResource,
	type PermissionScope,
} from "@workspace/shared";

import {
	PermissionAggregate as KitPermissionAggregate,
	type NewPermission as KitNewPermission,
	type PermissionModel,
	type PermissionState as KitPermissionState,
} from "@kit/authorization";

import { DeletedPermissionNotFoundError, SystemPermissionImmutableError } from "../errors/authorization.errors";
import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";

export { PERMISSION_GROUP_MAX_LENGTH, type PermissionChange, type PermissionRevision } from "@kit/authorization";

export type PermissionState = KitPermissionState<PermissionAction, PermissionResource, PermissionScope>;

/** What a new catalog permission is created with. It is never a system permission and is always GLOBAL. */
export type NewPermission = KitNewPermission<PermissionAction, PermissionResource>;

/** This product's permission vocabulary and refusals; API-created permissions are GLOBAL. */
const PERMISSION_MODEL: PermissionModel<PermissionAction, PermissionResource, PermissionScope> = {
	actionSchema: PermissionActionSchema,
	resourceSchema: PermissionResourceSchema,
	scopeSchema: PermissionScopeSchema,
	createdScope: "GLOBAL",
	systemPermissionImmutable: (permissionKey: string): Error => new SystemPermissionImmutableError(permissionKey),
	deletedPermissionNotFound: (permissionId: string): Error => new DeletedPermissionNotFoundError(permissionId),
	corruptState: (permissionId: string): Error => new CorruptAggregateStateError("Permission", permissionId),
};

/**
 * One catalog permission — `@kit/authorization`'s aggregate with this product's vocabulary and errors. System
 * permissions are synced from the code registry (`SyncPermissionRegistry`): never edited, deleted or created via the API.
 */
export class PermissionAggregate extends KitPermissionAggregate<PermissionAction, PermissionResource, PermissionScope> {
	private constructor(state: PermissionState, created: boolean) {
		super(state, PERMISSION_MODEL, created);
	}

	public static create(permission: NewPermission, now: EpochMs): PermissionAggregate {
		return new PermissionAggregate(KitPermissionAggregate.initialState(permission, PERMISSION_MODEL, now), true);
	}

	public static rehydrate(state: PermissionState): PermissionAggregate {
		return new PermissionAggregate(KitPermissionAggregate.validState(state, PERMISSION_MODEL), false);
	}
}
