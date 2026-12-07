import { UserAuthorizationAggregate as KitUserAuthorizationAggregate, type UserAuthorizationRules, type UserAuthorizationState } from "@kit/authorization";

import { AllowDenyConflictError, PermissionOverrideNotFoundError, RoleAssignmentNotFoundError, RoleLimitExceededError } from "../errors/authorization.errors";
import { MAX_ROLES_PER_USER } from "../rbac-catalog";
import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";

export type {
	DirectPermissionGrant,
	DirectPermissionOverride,
	ExpiredPermissionOverride,
	PermissionOverrideEffect,
	RoleSyncDiff,
	TrackedPermissionOverride,
	UserAuthorizationChange,
	UserAuthorizationState,
} from "@kit/authorization";

/** This product's role limit and refusals. */
const USER_AUTHORIZATION_RULES: UserAuthorizationRules = {
	maxRolesPerUser: MAX_ROLES_PER_USER,
	roleLimitExceeded: (maxRoles: number): Error => new RoleLimitExceededError(maxRoles),
	roleAssignmentNotFound: (roleId: string, userId: string): Error => new RoleAssignmentNotFoundError(roleId, userId),
	permissionOverrideNotFound: (userId: string, permissionId: string): Error => new PermissionOverrideNotFoundError(userId, permissionId),
	allowDenyConflict: (count: number): Error => new AllowDenyConflictError(count),
	corruptState: (userId: string): Error => new CorruptAggregateStateError("UserAuthorization", userId),
};

/**
 * One account's RBAC assignments: its direct roles and its direct permission overrides — `@kit/authorization`'s
 * aggregate with this product's role limit ({@link MAX_ROLES_PER_USER}) and errors.
 */
export class UserAuthorizationAggregate extends KitUserAuthorizationAggregate {
	private constructor(state: UserAuthorizationState) {
		super(state, USER_AUTHORIZATION_RULES);
	}

	public static rehydrate(state: UserAuthorizationState): UserAuthorizationAggregate {
		return new UserAuthorizationAggregate(KitUserAuthorizationAggregate.validState(state, USER_AUTHORIZATION_RULES));
	}

	/** @throws RoleLimitExceededError when a user would hold more than {@link MAX_ROLES_PER_USER} direct roles. */
	public static assertWithinRoleLimit(roleCount: number): void {
		KitUserAuthorizationAggregate.checkRoleLimit(roleCount, USER_AUTHORIZATION_RULES);
	}
}
