import type { EpochMs } from "@workspace/shared";

import { RoleAggregate as KitRoleAggregate, type NewRole, type RoleErrors, type RoleState } from "@kit/authorization";

import { DeletedRoleNotFoundError, SystemRoleImmutableError } from "../errors/authorization.errors";
import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";

export { ROLE_NAME_MAX_LENGTH, type NewRole, type RoleChange, type RoleRevision, type RoleState } from "@kit/authorization";

/** This product's refusals for a role. */
const ROLE_ERRORS: RoleErrors = {
	systemRoleImmutable: (roleName: string): Error => new SystemRoleImmutableError(roleName),
	deletedRoleNotFound: (roleId: string): Error => new DeletedRoleNotFoundError(roleId),
	corruptState: (roleId: string): Error => new CorruptAggregateStateError("Role", roleId),
};

/**
 * A role: its catalog row and its permission set — `@kit/authorization`'s aggregate with this product's errors. Roles
 * are flat; system roles are server-controlled and never deleted; every write is a soft delete or an update.
 */
export class RoleAggregate extends KitRoleAggregate {
	private constructor(state: RoleState, created: boolean) {
		super(state, ROLE_ERRORS, created);
	}

	public static create(role: NewRole, now: EpochMs): RoleAggregate {
		return new RoleAggregate(KitRoleAggregate.initialState(role, now), true);
	}

	/** Mapper-only. A stored row that breaks an invariant is refused, never loaded silently. */
	public static rehydrate(state: RoleState): RoleAggregate {
		return new RoleAggregate(KitRoleAggregate.validState(state, ROLE_ERRORS), false);
	}
}
