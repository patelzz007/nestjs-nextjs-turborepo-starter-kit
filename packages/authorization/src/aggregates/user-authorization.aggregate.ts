import { z } from "zod";

import type { EpochMs } from "@kit/core/contracts";

import type { RbacTargetAccount } from "../policies/rbac-policies";

/** Whether a direct override allows or denies its permission: a DENY beats every allow. */
export const OverrideEffectSchema = z.enum(["ALLOW", "DENY"]);
export type PermissionOverrideEffect = z.output<typeof OverrideEffectSchema>;

const DirectOverrideSchema = z.object({
	/** The override row's id. */
	id: z.string().min(1),
	permissionId: z.string().min(1),
	effect: OverrideEffectSchema,
	/** Epoch ms; `null` = no expiry. Expired overrides stay rows an admin manages until the expiry job retires them. */
	expiresAt: z.number().int().nonnegative().nullable(),
});

const UserAuthorizationStateSchema = z.object({
	userId: z.string().min(1),
	isSuperAdmin: z.boolean(),
	/** Live (not soft-deleted) direct role assignments. The roles' own state is not filtered. */
	roleIds: z.array(z.string().min(1)),
	/** Live direct permission overrides, expired ones included. */
	overrides: z.array(DirectOverrideSchema),
});

export type UserAuthorizationState = z.output<typeof UserAuthorizationStateSchema>;
export type DirectPermissionOverride = z.output<typeof DirectOverrideSchema>;

/** An override as the aggregate tracks it: `id` is `null` until a new grant is persisted. */
export interface TrackedPermissionOverride {
	readonly id: string | null;
	readonly permissionId: string;
	readonly effect: PermissionOverrideEffect;
	readonly expiresAt: number | null;
}

/** A persisted override the expiry retired (only loaded overrides can be expired, so the id is known). */
export interface ExpiredPermissionOverride {
	readonly id: string;
	readonly permissionId: string;
	readonly effect: PermissionOverrideEffect;
	readonly expiresAt: number;
}

/** A direct grant (or DENY override) for one user. */
export interface DirectPermissionGrant {
	readonly permissionId: string;
	readonly effect: PermissionOverrideEffect;
	/** Epoch ms; `undefined` keeps an existing expiry on re-grant (none for a new grant). */
	readonly expiresAt: EpochMs | undefined;
}

/** One change the repository writes on save, in order. */
export type UserAuthorizationChange =
	| { readonly kind: "role_assigned"; readonly roleId: string; readonly assignedBy: string }
	| { readonly kind: "role_unassigned"; readonly roleId: string }
	| { readonly kind: "roles_synced"; readonly roleIds: readonly string[]; readonly assignedBy: string }
	| { readonly kind: "permission_granted"; readonly grant: DirectPermissionGrant; readonly assignedBy: string }
	| { readonly kind: "permission_revoked"; readonly permissionId: string }
	| { readonly kind: "allow_grants_synced"; readonly permissionIds: readonly string[]; readonly assignedBy: string }
	| { readonly kind: "overrides_expired"; readonly overrideIds: readonly string[]; readonly expiredAt: EpochMs };

/** What a role sync added and removed (both are escalation-checked). */
export interface RoleSyncDiff {
	readonly added: readonly string[];
	readonly removed: readonly string[];
}

/**
 * The product's role limit and refusals.
 *
 * **Design:** Port (DIP).
 */
export interface UserAuthorizationRules {
	/** Most direct roles one user may hold (a guard rail on administrators' role design). */
	readonly maxRolesPerUser: number;
	roleLimitExceeded(maxRoles: number): Error;
	roleAssignmentNotFound(roleId: string, userId: string): Error;
	permissionOverrideNotFound(userId: string, permissionId: string): Error;
	/** A direct ALLOW sync listed permissions the user holds a DENY for (`count` of them). */
	allowDenyConflict(count: number): Error;
	corruptState(userId: string): Error;
}

/**
 * One account's RBAC assignments: its direct roles and its direct permission overrides (ALLOW grants and DENY
 * overrides). Invariants: at most `maxRolesPerUser` direct roles, and a direct ALLOW sync never silently turns a DENY
 * into an ALLOW. Escalation, separation-of-duty and last-holder rules read other aggregates and are the policies'.
 *
 * **How to use:** the product subclasses it with a private constructor passing its {@link UserAuthorizationRules}, and
 * a static `rehydrate` built on {@link validState}.
 * **Where to use:** the product's RBAC commands and repository.
 * **Design:** Aggregate root (Encapsulation); rules and refusals injected (DIP).
 */
export class UserAuthorizationAggregate {
	private readonly _changes: UserAuthorizationChange[] = [];
	private _roleIds: Set<string>;
	private readonly _overrides: Map<string, TrackedPermissionOverride>;

	/**
	 * Holds the loaded state and the product's rules.
	 *
	 * **How to use:** `super(state, rules)` from the product's subclass.
	 * **Where to use:** the subclass's `rehydrate` only.
	 * **Design:** Protected constructor (Encapsulation).
	 */
	protected constructor(
		private readonly _loaded: UserAuthorizationState,
		private readonly _rules: UserAuthorizationRules,
	) {
		this._roleIds = new Set<string>(_loaded.roleIds);
		this._overrides = new Map<string, TrackedPermissionOverride>(
			_loaded.overrides.map((override: DirectPermissionOverride): [string, TrackedPermissionOverride] => [override.permissionId, override]),
		);
	}

	/**
	 * A stored state, validated; a state that breaks an invariant is refused with `rules.corruptState`.
	 *
	 * **How to use:** in the subclass's `rehydrate`.
	 * **Where to use:** the subclass only.
	 * **Design:** Factory helper (SRP).
	 */
	protected static validState(state: UserAuthorizationState, rules: UserAuthorizationRules): UserAuthorizationState {
		const parsed = UserAuthorizationStateSchema.safeParse(state);
		if (!parsed.success) {
			throw rules.corruptState(state.userId);
		}
		return parsed.data;
	}

	/**
	 * Refuses a role count above the product's limit.
	 *
	 * **How to use:** `UserAuthorizationAggregate.checkRoleLimit(count, rules)` (also before loading an aggregate).
	 * **Where to use:** role assignment and sync.
	 * **Design:** Guard clause on the rules.
	 */
	public static checkRoleLimit(roleCount: number, rules: UserAuthorizationRules): void {
		if (roleCount > rules.maxRolesPerUser) {
			throw rules.roleLimitExceeded(rules.maxRolesPerUser);
		}
	}

	/**
	 * The account's user id.
	 *
	 * **How to use:** `assignments.userId`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor (Encapsulation).
	 */
	public get userId(): string {
		return this._loaded.userId;
	}

	/**
	 * The account as the escalation policy sees it.
	 *
	 * **How to use:** `policy.assertCanManageAccount(actor, assignments.account)`.
	 * **Where to use:** RBAC commands.
	 * **Design:** Derived accessor.
	 */
	public get account(): RbacTargetAccount {
		return { userId: this._loaded.userId, isSuperAdmin: this._loaded.isSuperAdmin };
	}

	/**
	 * The directly assigned role ids.
	 *
	 * **How to use:** `assignments.assignedRoleIds`.
	 * **Where to use:** commands and responses.
	 * **Design:** Defensive copy.
	 */
	public get assignedRoleIds(): readonly string[] {
		return [...this._roleIds];
	}

	/**
	 * Whether a role is directly assigned.
	 *
	 * **How to use:** `assignments.hasRole(roleId)`.
	 * **Where to use:** commands.
	 * **Design:** Query method.
	 */
	public hasRole(roleId: string): boolean {
		return this._roleIds.has(roleId);
	}

	/**
	 * The live overrides of one effect.
	 *
	 * **How to use:** `assignments.overridesWithEffect("DENY")`.
	 * **Where to use:** commands and responses.
	 * **Design:** Query method.
	 */
	public overridesWithEffect(effect: PermissionOverrideEffect): readonly TrackedPermissionOverride[] {
		return [...this._overrides.values()].filter((override: TrackedPermissionOverride): boolean => override.effect === effect);
	}

	/**
	 * Assigns (or re-assigns) a role within the limit; a re-assignment revives the row and re-stamps who assigned it.
	 *
	 * **How to use:** `assignments.assignRole(roleId, actorId)`.
	 * **Where to use:** the assign command.
	 * **Design:** Command method.
	 */
	public assignRole(roleId: string, assignedBy: string): void {
		UserAuthorizationAggregate.checkRoleLimit(new Set<string>([...this._roleIds, roleId]).size, this._rules);
		this._roleIds.add(roleId);
		this._changes.push({ kind: "role_assigned", roleId, assignedBy });
	}

	/**
	 * Attaches a server-chosen role at provisioning (a default role, the bootstrap SuperAdmin). The role is fixed by the
	 * server, not requested by a caller, so the per-user limit does not apply.
	 *
	 * **How to use:** `assignments.attachProvisioningRole(roleId, systemActorId)`.
	 * **Where to use:** account provisioning only.
	 * **Design:** Command method.
	 */
	public attachProvisioningRole(roleId: string, assignedBy: string): void {
		this._roleIds.add(roleId);
		this._changes.push({ kind: "role_assigned", roleId, assignedBy });
	}

	/**
	 * Removes a directly assigned role; refuses one that is not assigned.
	 *
	 * **How to use:** `assignments.unassignRole(roleId)`.
	 * **Where to use:** the unassign command.
	 * **Design:** Command method.
	 */
	public unassignRole(roleId: string): void {
		if (!this._roleIds.delete(roleId)) {
			throw this._rules.roleAssignmentNotFound(roleId, this._loaded.userId);
		}
		this._changes.push({ kind: "role_unassigned", roleId });
	}

	/**
	 * Replaces the direct role set within the limit; returns what was added and removed.
	 *
	 * **How to use:** `const { added, removed } = assignments.syncRoles(roleIds, actorId)`.
	 * **Where to use:** the sync command (both sides are escalation-checked).
	 * **Design:** Command method.
	 */
	public syncRoles(roleIds: readonly string[], assignedBy: string): RoleSyncDiff {
		const desired: string[] = [...new Set<string>(roleIds)];
		UserAuthorizationAggregate.checkRoleLimit(desired.length, this._rules);
		const current: string[] = [...this._roleIds];
		const diff: RoleSyncDiff = {
			added: desired.filter((roleId: string): boolean => !this._roleIds.has(roleId)),
			removed: current.filter((roleId: string): boolean => !desired.includes(roleId)),
		};
		this._roleIds = new Set<string>(desired);
		this._changes.push({ kind: "roles_synced", roleIds: desired, assignedBy });
		return diff;
	}

	/**
	 * Grants a direct ALLOW, or sets a DENY override. A re-grant replaces the override (keeping its row and, when no new
	 * expiry is given, its expiry).
	 *
	 * **How to use:** `assignments.grantPermission({ permissionId, effect, expiresAt }, actorId)`.
	 * **Where to use:** the grant command.
	 * **Design:** Command method.
	 */
	public grantPermission(grant: DirectPermissionGrant, assignedBy: string): void {
		const existing = this._overrides.get(grant.permissionId);
		this._overrides.set(grant.permissionId, {
			id: existing?.id ?? null,
			permissionId: grant.permissionId,
			effect: grant.effect,
			expiresAt: grant.expiresAt ?? existing?.expiresAt ?? null,
		});
		this._changes.push({ kind: "permission_granted", grant, assignedBy });
	}

	/**
	 * Removes a direct grant or DENY override; refuses when there is none.
	 *
	 * **How to use:** `assignments.revokePermission(permissionId)`.
	 * **Where to use:** the revoke command.
	 * **Design:** Command method.
	 */
	public revokePermission(permissionId: string): void {
		if (!this._overrides.delete(permissionId)) {
			throw this._rules.permissionOverrideNotFound(this._loaded.userId, permissionId);
		}
		this._changes.push({ kind: "permission_revoked", permissionId });
	}

	/**
	 * Replaces the direct ALLOW grants (no expiry). DENY overrides are never touched, and listing a permission the user
	 * holds a DENY for is refused: the DENY must be lifted with an explicit revoke. Returns the ALLOW grants the sync
	 * removes (they are escalation-checked like additions).
	 *
	 * **How to use:** `const removed = assignments.syncAllowGrants(ids, actorId)`.
	 * **Where to use:** the sync command.
	 * **Design:** Command method.
	 */
	public syncAllowGrants(permissionIds: readonly string[], assignedBy: string): readonly string[] {
		const desired: string[] = [...new Set<string>(permissionIds)];
		const denied = this.overridesWithEffect("DENY").filter((override: TrackedPermissionOverride): boolean => desired.includes(override.permissionId)).length;
		if (denied > 0) {
			throw this._rules.allowDenyConflict(denied);
		}
		const removed: string[] = this.overridesWithEffect("ALLOW")
			.filter((override: TrackedPermissionOverride): boolean => !desired.includes(override.permissionId))
			.map((override: TrackedPermissionOverride): string => override.permissionId);
		for (const permissionId of removed) {
			this._overrides.delete(permissionId);
		}
		for (const permissionId of desired) {
			const existing = this._overrides.get(permissionId);
			this._overrides.set(permissionId, { id: existing?.id ?? null, permissionId, effect: "ALLOW", expiresAt: null });
		}
		this._changes.push({ kind: "allow_grants_synced", permissionIds: desired, assignedBy });
		return removed;
	}

	/**
	 * Retires every persisted override (ALLOW or DENY) whose expiry is before `now`. Evaluation already ignores them;
	 * this makes the change durable, audited and session-revoking.
	 *
	 * **How to use:** `assignments.expireOverrides(now)`.
	 * **Where to use:** the expiry job.
	 * **Design:** Command method.
	 */
	public expireOverrides(now: EpochMs): readonly ExpiredPermissionOverride[] {
		const expired: ExpiredPermissionOverride[] = [];
		for (const override of this._overrides.values()) {
			if (override.id !== null && override.expiresAt !== null && override.expiresAt < now) {
				expired.push({ id: override.id, permissionId: override.permissionId, effect: override.effect, expiresAt: override.expiresAt });
			}
		}
		if (expired.length === 0) {
			return [];
		}
		for (const override of expired) {
			this._overrides.delete(override.permissionId);
		}
		this._changes.push({ kind: "overrides_expired", overrideIds: expired.map((override: ExpiredPermissionOverride): string => override.id), expiredAt: now });
		return expired;
	}

	/**
	 * Returns and clears the pending changes. Called once by the repository on save.
	 *
	 * **How to use:** `assignments.pullChanges()`.
	 * **Where to use:** the repository.
	 * **Design:** Unit-of-work handoff (SRP).
	 */
	public pullChanges(): readonly UserAuthorizationChange[] {
		return this._changes.splice(0, this._changes.length);
	}
}
