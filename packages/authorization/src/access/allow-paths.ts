import type { EpochMs } from "@kit/core/contracts";

import { DENIED, isLiveAt, permissionSatisfies, type AccessDecision, type AccessFacts, type AccessRequest, type AllowPathName } from "./access-model";

/**
 * One way a request can be allowed.
 *
 * **Design:** Strategy — the decider holds a list of these and never knows which is which (OCP: a fifth path is a new
 * class).
 */
export interface AllowPath<TResource extends string, TAction extends string, TShareLevel extends string> {
	readonly name: AllowPathName;
	allows(request: AccessRequest<TResource, TAction>, facts: AccessFacts<TResource, TAction, TShareLevel>, now: EpochMs): Promise<boolean>;
}

/**
 * Who owns a record (`null`: no such record, or the type has no owner). Read from the database, never the request.
 *
 * **Design:** Port (DIP) — the lookup lives in the product's infrastructure.
 */
export interface RecordOwnership<TResource extends string> {
	ownerOf(resource: TResource, resourceId: string): Promise<string | null>;
}

/**
 * The role's permissions, inside the member's stores.
 *
 * **How to use:** `new RoleAllowPath()` in the decider's list.
 * **Where to use:** the product's `AccessDecider`.
 * **Design:** Strategy (SRP: one question).
 */
export class RoleAllowPath<TResource extends string, TAction extends string, TShareLevel extends string> implements AllowPath<TResource, TAction, TShareLevel> {
	public readonly name: AllowPathName = "role";

	/**
	 * Allows a held role permission on a record inside the member's stores.
	 *
	 * **How to use:** called by the decider.
	 * **Where to use:** `AccessDecider` only.
	 * **Design:** Strategy method.
	 */
	public allows(request: AccessRequest<TResource, TAction>, facts: AccessFacts<TResource, TAction, TShareLevel>): Promise<boolean> {
		const inScope = facts.stores.covers(request.target?.locationId);
		return Promise.resolve(inScope && facts.rolePermissions.some((held): boolean => permissionSatisfies(held, request.permission)));
	}
}

/**
 * An extra permission, unexpired at `now`. Its scope is the grant's store (or the whole tenant) INTERSECTED with the
 * member's stores: a grant for a store the member no longer covers is inert, and works again when the store is added
 * back. A store-limited grant never satisfies a record that has no store.
 *
 * **How to use:** `new GrantAllowPath()` in the decider's list.
 * **Where to use:** the product's `AccessDecider`.
 * **Design:** Strategy (SRP).
 */
export class GrantAllowPath<TResource extends string, TAction extends string, TShareLevel extends string> implements AllowPath<TResource, TAction, TShareLevel> {
	public readonly name: AllowPathName = "grant";

	/**
	 * Allows a live grant of the permission within the member's stores.
	 *
	 * **How to use:** called by the decider.
	 * **Where to use:** `AccessDecider` only.
	 * **Design:** Strategy method.
	 */
	public allows(request: AccessRequest<TResource, TAction>, facts: AccessFacts<TResource, TAction, TShareLevel>, now: EpochMs): Promise<boolean> {
		const locationId = request.target?.locationId;
		const allowed =
			facts.stores.covers(locationId) &&
			facts.grants.some(
				(grant): boolean =>
					isLiveAt(grant.expiresAt, now) &&
					permissionSatisfies(grant.permission, request.permission) &&
					(grant.locationId === null || (locationId !== undefined && grant.locationId === locationId)),
			);
		return Promise.resolve(allowed);
	}
}

/**
 * One record shared with the member: each share level gives the actions the product maps it to (VIEW reads, EDIT reads
 * and updates) — on that record only.
 *
 * **How to use:** `new ShareAllowPath({ VIEW: ["READ"], EDIT: ["READ", "UPDATE"] })`.
 * **Where to use:** the product's `AccessDecider`.
 * **Design:** Strategy (SRP); the level → actions table is data (OCP).
 */
export class ShareAllowPath<TResource extends string, TAction extends string, TShareLevel extends string> implements AllowPath<TResource, TAction, TShareLevel> {
	public readonly name: AllowPathName = "share";

	/**
	 * Binds the path to the product's share levels.
	 *
	 * **How to use:** `new ShareAllowPath(levelActions)`.
	 * **Where to use:** the decider's construction.
	 * **Design:** Constructor injection of the vocabulary (DIP).
	 */
	public constructor(private readonly _levelActions: Readonly<Record<TShareLevel, readonly TAction[]>>) {}

	/**
	 * Allows a live share of exactly this record at a level that gives the action.
	 *
	 * **How to use:** called by the decider.
	 * **Where to use:** `AccessDecider` only.
	 * **Design:** Strategy method.
	 */
	public allows(request: AccessRequest<TResource, TAction>, facts: AccessFacts<TResource, TAction, TShareLevel>, now: EpochMs): Promise<boolean> {
		const target = request.target;
		if (target?.resourceId === undefined || target.resource !== request.permission.resource) {
			return Promise.resolve(false);
		}
		const { resourceId } = target;
		return Promise.resolve(
			facts.shares.some(
				(share): boolean =>
					share.resource === target.resource &&
					share.resourceId === resourceId &&
					isLiveAt(share.expiresAt, now) &&
					this._levelActions[share.level].includes(request.permission.action),
			),
		);
	}
}

/**
 * The one implicit path: the owner of a record may perform the ownership actions (read and update) on THAT record —
 * never delete it, never a lifecycle verb, never another record.
 *
 * **How to use:** `new OwnershipAllowPath(ownership, ["READ", "UPDATE"])`.
 * **Where to use:** the product's `AccessDecider`.
 * **Design:** Strategy (SRP); the ownership lookup is a port (DIP).
 */
export class OwnershipAllowPath<TResource extends string, TAction extends string, TShareLevel extends string> implements AllowPath<TResource, TAction, TShareLevel> {
	public readonly name: AllowPathName = "ownership";

	/**
	 * Binds the path to the ownership lookup and the actions ownership gives.
	 *
	 * **How to use:** `new OwnershipAllowPath(ownership, actions)`.
	 * **Where to use:** the decider's construction.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(
		private readonly _ownership: RecordOwnership<TResource>,
		private readonly _actions: readonly TAction[],
	) {}

	/**
	 * Allows an ownership action on a record the requester owns.
	 *
	 * **How to use:** called by the decider.
	 * **Where to use:** `AccessDecider` only.
	 * **Design:** Strategy method.
	 */
	public async allows(request: AccessRequest<TResource, TAction>): Promise<boolean> {
		const target = request.target;
		if (target?.resourceId === undefined || target.resource !== request.permission.resource || !this._actions.includes(request.permission.action)) {
			return false;
		}
		return (await this._ownership.ownerOf(target.resource, target.resourceId)) === request.userId;
	}
}

/**
 * Deny by default, allow by exactly one of the paths: they are tried in order; the first that allows answers, and
 * names itself so audits and tests can assert WHY.
 *
 * **How to use:** `new AccessDecider([role, grant, share, ownership]).decide(request, facts, now)`.
 * **Where to use:** every authorization check (route guards, capability gates, record checks).
 * **Design:** Chain of strategies (OCP, LSP: any `AllowPath` can be added or swapped); a pure domain service — the
 * facts and `now` are inputs, so every expiry boundary is testable with a fixed clock.
 */
export class AccessDecider<TResource extends string, TAction extends string, TShareLevel extends string> {
	/**
	 * Holds the ordered paths.
	 *
	 * **How to use:** `new AccessDecider(paths)`.
	 * **Where to use:** the product's authorization module.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(private readonly _paths: readonly AllowPath<TResource, TAction, TShareLevel>[]) {}

	/**
	 * The first path that allows the request, or a denial: nothing is allowed unless a path says so.
	 *
	 * **How to use:** `await decider.decide(request, facts, now)`.
	 * **Where to use:** authorization checks.
	 * **Design:** Chain of responsibility over the strategies.
	 */
	public async decide(request: AccessRequest<TResource, TAction>, facts: AccessFacts<TResource, TAction, TShareLevel>, now: EpochMs): Promise<AccessDecision> {
		for (const path of this._paths) {
			if (await path.allows(request, facts, now)) {
				return { allowed: true, path: path.name };
			}
		}
		return DENIED;
	}
}
