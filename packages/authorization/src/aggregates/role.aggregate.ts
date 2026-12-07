import { z } from "zod";

import type { EpochMs } from "@kit/core/contracts";

/** `Role.name` column width. */
export const ROLE_NAME_MAX_LENGTH = 100;

const RoleStateSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1).max(ROLE_NAME_MAX_LENGTH),
	description: z.string().nullable(),
	isActive: z.boolean(),
	isSystem: z.boolean(),
	isDeleted: z.boolean(),
	deletedAt: z.number().int().nonnegative().nullable(),
	createdAt: z.number().int().nonnegative(),
	updatedAt: z.number().int().nonnegative(),
});

/** One persisted role, as the mapper hands it to the product's `rehydrate`. */
export type RoleState = z.output<typeof RoleStateSchema>;

/** Fields an API caller may change on a non-system role. `undefined` leaves a field as it is. */
export interface RoleRevision {
	readonly name?: string | undefined;
	readonly description?: string | undefined;
	readonly isActive?: boolean | undefined;
}

/** What a new (never system) role is created with. */
export interface NewRole {
	readonly id: string;
	readonly name: string;
	readonly description: string | null;
}

/** One change the repository writes on save, in order. */
export type RoleChange =
	| { readonly kind: "created" }
	| { readonly kind: "revised"; readonly revision: RoleRevision }
	| { readonly kind: "removed" }
	| { readonly kind: "restored" }
	| { readonly kind: "permissions_synced"; readonly permissionIds: readonly string[]; readonly assignedBy: string };

/**
 * The refusals a role makes, as the product's own errors (its codes and envelope).
 *
 * **Design:** Port (DIP) — the rules are the kit's, the error classes the product's.
 */
export interface RoleErrors {
	/** A system role's name, state or permissions were about to change. */
	systemRoleImmutable(roleName: string): Error;
	/** A restore of a role that is not deleted. */
	deletedRoleNotFound(roleId: string): Error;
	/** A stored row breaks an invariant (never loaded silently). */
	corruptState(roleId: string): Error;
}

/**
 * A role: its catalogue row and its permission set. Roles are flat: no role inherits another's permissions. System
 * roles (`isSystem`) are server-controlled: their name, state and permission set never change through the API, and
 * they are never deleted. Every write is a soft delete or an update, recorded as a change the repository writes.
 *
 * **How to use:** the product subclasses it with a private constructor passing its {@link RoleErrors}, and static
 * `create(role, now)` / `rehydrate(state)` built on {@link initialState} / {@link validState}.
 * **Where to use:** the product's RBAC commands and its role repository.
 * **Design:** Aggregate root (Encapsulation: state changes only through methods that keep its invariants); the
 * refusals are injected (DIP); Inheritance for the product's binding.
 */
export class RoleAggregate {
	private readonly _changes: RoleChange[] = [];

	/**
	 * Holds the state and the product's errors; a new role records its creation.
	 *
	 * **How to use:** `super(state, errors, created)` from the product's subclass.
	 * **Where to use:** the subclass's factories only.
	 * **Design:** Protected constructor (Encapsulation): only the named factories make aggregates.
	 */
	protected constructor(
		private _state: RoleState,
		private readonly _errors: RoleErrors,
		created: boolean,
	) {
		if (created) {
			this._changes.push({ kind: "created" });
		}
	}

	/**
	 * The state of a new, active, non-system role.
	 *
	 * **How to use:** `new ProductRole(RoleAggregate.initialState(role, now), true)` in `create`.
	 * **Where to use:** the subclass's `create`.
	 * **Design:** Factory helper (SRP: the starting invariants in one place).
	 */
	protected static initialState(role: NewRole, now: EpochMs): RoleState {
		return RoleStateSchema.parse({
			id: role.id,
			name: role.name,
			description: role.description,
			isActive: true,
			isSystem: false,
			isDeleted: false,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		});
	}

	/**
	 * A stored row, validated; a row that breaks an invariant is refused with `errors.corruptState`.
	 *
	 * **How to use:** `new ProductRole(RoleAggregate.validState(state, errors), false)` in `rehydrate`.
	 * **Where to use:** the subclass's `rehydrate`.
	 * **Design:** Factory helper (SRP).
	 */
	protected static validState(state: RoleState, errors: RoleErrors): RoleState {
		const parsed = RoleStateSchema.safeParse(state);
		if (!parsed.success) {
			throw errors.corruptState(state.id);
		}
		return parsed.data;
	}

	/**
	 * The role's id.
	 *
	 * **How to use:** `role.id`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor (Encapsulation).
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * The role's name.
	 *
	 * **How to use:** `role.name`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor (Encapsulation).
	 */
	public get name(): string {
		return this._state.name;
	}

	/**
	 * Whether the role is soft-deleted.
	 *
	 * **How to use:** `role.isDeleted`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor (Encapsulation).
	 */
	public get isDeleted(): boolean {
		return this._state.isDeleted;
	}

	/**
	 * A copy of the current state (responses, persistence).
	 *
	 * **How to use:** `role.snapshot()`.
	 * **Where to use:** mappers and responses.
	 * **Design:** Defensive copy (Encapsulation).
	 */
	public snapshot(): RoleState {
		return { ...this._state };
	}

	/**
	 * Refuses any change to a system role. Called before any escalation check.
	 *
	 * **How to use:** `role.assertMutable()`.
	 * **Where to use:** commands, before reading what the actor holds.
	 * **Design:** Guard clause.
	 */
	public assertMutable(): void {
		if (this._state.isSystem) {
			throw this._errors.systemRoleImmutable(this._state.name);
		}
	}

	/**
	 * The new name when `revision` renames the role, otherwise null (a rename must not collide with any role, deleted
	 * ones included).
	 *
	 * **How to use:** `role.newNameIn(revision)`, then check uniqueness.
	 * **Where to use:** the revise command.
	 * **Design:** Query method.
	 */
	public newNameIn(revision: RoleRevision): string | null {
		return revision.name !== undefined && revision.name !== this._state.name ? revision.name : null;
	}

	/**
	 * Changes the given fields of a non-system role.
	 *
	 * **How to use:** `role.revise(revision, now)`.
	 * **Where to use:** the revise command.
	 * **Design:** Command method keeping the invariants (re-validated).
	 */
	public revise(revision: RoleRevision, now: EpochMs): void {
		this.assertMutable();
		this._state = RoleStateSchema.parse({
			...this._state,
			...(revision.name === undefined ? {} : { name: revision.name }),
			...(revision.description === undefined ? {} : { description: revision.description }),
			...(revision.isActive === undefined ? {} : { isActive: revision.isActive }),
			updatedAt: now,
		});
		this._changes.push({ kind: "revised", revision });
	}

	/**
	 * Soft-deletes a non-system role.
	 *
	 * **How to use:** `role.remove(now)`.
	 * **Where to use:** the remove command.
	 * **Design:** Command method (soft delete, never a hard delete).
	 */
	public remove(now: EpochMs): void {
		this.assertMutable();
		this._state = { ...this._state, isDeleted: true, deletedAt: now, updatedAt: now };
		this._changes.push({ kind: "removed" });
	}

	/**
	 * Brings a deleted role back live and active; refuses a role that is not deleted.
	 *
	 * **How to use:** `role.restore(now)`.
	 * **Where to use:** the restore command.
	 * **Design:** Command method.
	 */
	public restore(now: EpochMs): void {
		if (!this._state.isDeleted) {
			throw this._errors.deletedRoleNotFound(this._state.id);
		}
		this._state = { ...this._state, isDeleted: false, deletedAt: null, isActive: true, updatedAt: now };
		this._changes.push({ kind: "restored" });
	}

	/**
	 * Replaces the role's permission set (the caller has verified every id names a live permission); duplicates are
	 * dropped.
	 *
	 * **How to use:** `role.syncPermissions(ids, actorId, now)`.
	 * **Where to use:** the sync command.
	 * **Design:** Command method.
	 */
	public syncPermissions(permissionIds: readonly string[], assignedBy: string, now: EpochMs): void {
		this.assertMutable();
		this._state = { ...this._state, updatedAt: now };
		this._changes.push({ kind: "permissions_synced", permissionIds: [...new Set<string>(permissionIds)], assignedBy });
	}

	/**
	 * Returns and clears the pending changes. Called once by the repository on save.
	 *
	 * **How to use:** `for (const change of role.pullChanges()) …`.
	 * **Where to use:** the role repository.
	 * **Design:** Unit-of-work handoff (SRP: the aggregate records, the repository writes).
	 */
	public pullChanges(): readonly RoleChange[] {
		return this._changes.splice(0, this._changes.length);
	}
}
