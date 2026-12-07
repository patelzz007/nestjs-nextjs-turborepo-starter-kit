import { z } from "zod";

import type { EpochMs } from "@kit/core/contracts";

import { permissionKeyOf } from "../access/access-model";

/** `Permission.group` column width. */
export const PERMISSION_GROUP_MAX_LENGTH = 100;

/** One persisted catalogue permission. */
export interface PermissionState<TAction extends string, TResource extends string, TScope extends string> {
	readonly id: string;
	readonly action: TAction;
	readonly resource: TResource;
	readonly scope: TScope;
	readonly description: string | null;
	readonly group: string | null;
	readonly isSystem: boolean;
	readonly isDeleted: boolean;
	readonly deletedAt: number | null;
	readonly createdAt: number;
	readonly updatedAt: number;
}

/** Metadata an API caller may change on a non-system permission. `undefined` leaves a field as it is. */
export interface PermissionRevision {
	readonly description?: string | undefined;
	readonly group?: string | undefined;
}

/** What a new catalogue permission is created with. It is never a system permission. */
export interface NewPermission<TAction extends string, TResource extends string> {
	readonly id: string;
	readonly action: TAction;
	readonly resource: TResource;
	readonly description: string | null;
	readonly group: string | null;
}

/** One change the repository writes on save, in order. */
export type PermissionChange =
	| { readonly kind: "created" }
	| { readonly kind: "revised"; readonly revision: PermissionRevision }
	| { readonly kind: "removed" }
	| { readonly kind: "restored" };

/**
 * The product's permission vocabulary and refusals.
 *
 * **Design:** Port (DIP).
 */
export interface PermissionModel<TAction extends string, TResource extends string, TScope extends string> {
	readonly actionSchema: z.ZodType<TAction>;
	readonly resourceSchema: z.ZodType<TResource>;
	readonly scopeSchema: z.ZodType<TScope>;
	/** The scope every permission created through the API gets (`GLOBAL`). */
	readonly createdScope: TScope;
	/** A registry-synced permission was about to change. */
	systemPermissionImmutable(permissionKey: string): Error;
	/** A restore of a permission that is not deleted. */
	deletedPermissionNotFound(permissionId: string): Error;
	/** A stored row breaks an invariant. */
	corruptState(permissionId: string): Error;
}

/**
 * The state schema for a product's permission vocabulary.
 *
 * **Design:** Schema factory (SRP); the vocabulary is the model's.
 */
function permissionStateSchema<TAction extends string, TResource extends string, TScope extends string>(
	model: PermissionModel<TAction, TResource, TScope>,
): z.ZodType<PermissionState<TAction, TResource, TScope>> {
	return z.object({
		id: z.string().min(1),
		action: model.actionSchema,
		resource: model.resourceSchema,
		scope: model.scopeSchema,
		description: z.string().nullable(),
		group: z.string().max(PERMISSION_GROUP_MAX_LENGTH).nullable(),
		isSystem: z.boolean(),
		isDeleted: z.boolean(),
		deletedAt: z.number().int().nonnegative().nullable(),
		createdAt: z.number().int().nonnegative(),
		updatedAt: z.number().int().nonnegative(),
	});
}

/**
 * One catalogue permission. System permissions (`isSystem`) are synced from the product's code registry: they cannot
 * be edited or deleted through the API, and no caller creates one.
 *
 * **How to use:** the product subclasses it with a private constructor passing its {@link PermissionModel}, and static
 * `create` / `rehydrate` built on {@link initialState} / {@link validState}.
 * **Where to use:** the product's permission commands and repository.
 * **Design:** Aggregate root (Encapsulation); the vocabulary and refusals are injected (DIP).
 */
export class PermissionAggregate<TAction extends string, TResource extends string, TScope extends string> {
	private readonly _changes: PermissionChange[] = [];

	/**
	 * Holds the state and the product's model; a new permission records its creation.
	 *
	 * **How to use:** `super(state, model, created)` from the product's subclass.
	 * **Where to use:** the subclass's factories only.
	 * **Design:** Protected constructor (Encapsulation).
	 */
	protected constructor(
		private _state: PermissionState<TAction, TResource, TScope>,
		private readonly _model: PermissionModel<TAction, TResource, TScope>,
		created: boolean,
	) {
		if (created) {
			this._changes.push({ kind: "created" });
		}
	}

	/**
	 * The state of a new, non-system permission with the model's created scope.
	 *
	 * **How to use:** in the subclass's `create`.
	 * **Where to use:** the subclass only.
	 * **Design:** Factory helper (SRP).
	 */
	protected static initialState<TAction extends string, TResource extends string, TScope extends string>(
		permission: NewPermission<TAction, TResource>,
		model: PermissionModel<TAction, TResource, TScope>,
		now: EpochMs,
	): PermissionState<TAction, TResource, TScope> {
		return permissionStateSchema(model).parse({
			id: permission.id,
			action: permission.action,
			resource: permission.resource,
			scope: model.createdScope,
			description: permission.description,
			group: permission.group,
			isSystem: false,
			isDeleted: false,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		});
	}

	/**
	 * A stored row, validated; a row that breaks an invariant is refused with `model.corruptState`.
	 *
	 * **How to use:** in the subclass's `rehydrate`.
	 * **Where to use:** the subclass only.
	 * **Design:** Factory helper (SRP).
	 */
	protected static validState<TAction extends string, TResource extends string, TScope extends string>(
		state: PermissionState<TAction, TResource, TScope>,
		model: PermissionModel<TAction, TResource, TScope>,
	): PermissionState<TAction, TResource, TScope> {
		const parsed = permissionStateSchema(model).safeParse(state);
		if (!parsed.success) {
			throw model.corruptState(state.id);
		}
		return parsed.data;
	}

	/**
	 * The permission's id.
	 *
	 * **How to use:** `permission.id`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor (Encapsulation).
	 */
	public get id(): string {
		return this._state.id;
	}

	/**
	 * Whether the permission is soft-deleted.
	 *
	 * **How to use:** `permission.isDeleted`.
	 * **Where to use:** anywhere.
	 * **Design:** Read-only accessor (Encapsulation).
	 */
	public get isDeleted(): boolean {
		return this._state.isDeleted;
	}

	/**
	 * `ACTION:RESOURCE` of this permission.
	 *
	 * **How to use:** `permission.key`.
	 * **Where to use:** sets, logs, errors.
	 * **Design:** Derived accessor.
	 */
	public get key(): string {
		return permissionKeyOf(this._state);
	}

	/**
	 * The pair the escalation subset rule compares.
	 *
	 * **How to use:** `permission.pair`.
	 * **Where to use:** reach checks.
	 * **Design:** Derived accessor.
	 */
	public get pair(): { readonly action: TAction; readonly resource: TResource } {
		return { action: this._state.action, resource: this._state.resource };
	}

	/**
	 * A copy of the current state.
	 *
	 * **How to use:** `permission.snapshot()`.
	 * **Where to use:** mappers and responses.
	 * **Design:** Defensive copy (Encapsulation).
	 */
	public snapshot(): PermissionState<TAction, TResource, TScope> {
		return { ...this._state };
	}

	/**
	 * Refuses any change to a registry-synced permission.
	 *
	 * **How to use:** `permission.assertMutable()`.
	 * **Where to use:** commands.
	 * **Design:** Guard clause.
	 */
	public assertMutable(): void {
		if (this._state.isSystem) {
			throw this._model.systemPermissionImmutable(this.key);
		}
	}

	/**
	 * Changes metadata only: it never changes anyone's access.
	 *
	 * **How to use:** `permission.revise(revision, now)`.
	 * **Where to use:** the revise command.
	 * **Design:** Command method (re-validated).
	 */
	public revise(revision: PermissionRevision, now: EpochMs): void {
		this.assertMutable();
		this._state = permissionStateSchema(this._model).parse({
			...this._state,
			...(revision.description === undefined ? {} : { description: revision.description }),
			...(revision.group === undefined ? {} : { group: revision.group }),
			updatedAt: now,
		});
		this._changes.push({ kind: "revised", revision });
	}

	/**
	 * Soft-deletes a non-system permission.
	 *
	 * **How to use:** `permission.remove(now)`.
	 * **Where to use:** the remove command.
	 * **Design:** Command method (soft delete).
	 */
	public remove(now: EpochMs): void {
		this.assertMutable();
		this._state = { ...this._state, isDeleted: true, deletedAt: now, updatedAt: now };
		this._changes.push({ kind: "removed" });
	}

	/**
	 * Brings a deleted permission back; refuses one that is not deleted.
	 *
	 * **How to use:** `permission.restore(now)`.
	 * **Where to use:** the restore command.
	 * **Design:** Command method.
	 */
	public restore(now: EpochMs): void {
		if (!this._state.isDeleted) {
			throw this._model.deletedPermissionNotFound(this._state.id);
		}
		this._state = { ...this._state, isDeleted: false, deletedAt: null, updatedAt: now };
		this._changes.push({ kind: "restored" });
	}

	/**
	 * Returns and clears the pending changes. Called once by the repository on save.
	 *
	 * **How to use:** `permission.pullChanges()`.
	 * **Where to use:** the permission repository.
	 * **Design:** Unit-of-work handoff (SRP).
	 */
	public pullChanges(): readonly PermissionChange[] {
		return this._changes.splice(0, this._changes.length);
	}
}
