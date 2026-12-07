import { z } from "zod";

import type { EpochMs } from "@kit/core/contracts";

import type { StoreScope } from "./store-scope";

// ── The question, the facts and the answer (ADR 067) ─────────────────────────────────────────────
// Plain, framework-free data, generic over the product's permission vocabulary: the same request shape is decided for
// a platform user and for a tenant member, so every caller (a route guard, a capability gate, a service checking one
// record) asks the same question.

/** A permission: one action on one resource. */
export interface PermissionPair<TResource extends string, TAction extends string> {
	readonly resource: TResource;
	readonly action: TAction;
}

/** The record a check is about. `locationId` is the record's store, when it has one. */
export interface AccessTarget<TResource extends string> {
	readonly resource: TResource;
	readonly resourceId?: string;
	readonly locationId?: string;
}

/** "May `userId` do `permission` (inside `tenantId`, on `target`)?" */
export interface AccessRequest<TResource extends string, TAction extends string> {
	readonly userId: string;
	/** The verified tenant the request acts in; absent = a platform request. */
	readonly tenantId?: string;
	readonly permission: PermissionPair<TResource, TAction>;
	readonly target?: AccessTarget<TResource>;
}

/** The four ways a request can be allowed, in the order they are tried. */
export const AllowPathNameSchema = z.enum(["role", "grant", "share", "ownership"]);
export type AllowPathName = z.output<typeof AllowPathNameSchema>;

/** The answer, and which path gave it (`null` when nothing allowed it — deny by default). */
export interface AccessDecision {
	readonly allowed: boolean;
	readonly path: AllowPathName | null;
}

/** Deny by default: what a request gets when no allow path says yes. */
export const DENIED: AccessDecision = { allowed: false, path: null };

/** An extra permission given to one member (or platform user) on top of their role. */
export interface ActiveGrant<TResource extends string, TAction extends string> {
	readonly permission: PermissionPair<TResource, TAction>;
	/** The one store the grant is limited to; `null` = the whole tenant (or a platform grant). */
	readonly locationId: string | null;
	/** End of a temporary grant; `null` = permanent. */
	readonly expiresAt: EpochMs | null;
}

/** One record shared with the member. */
export interface ActiveShare<TResource extends string, TShareLevel extends string> {
	readonly resource: TResource;
	readonly resourceId: string;
	readonly level: TShareLevel;
	readonly expiresAt: EpochMs | null;
}

/**
 * The subject's standing for one decision: the permissions of their role, the stores those permissions reach, and
 * their grants and shares. Every list holds live rows only (not deleted, of an active membership); expiry is decided
 * against the decision's `now`, never filtered in advance.
 */
export interface AccessFacts<TResource extends string, TAction extends string, TShareLevel extends string> {
	readonly rolePermissions: readonly PermissionPair<TResource, TAction>[];
	readonly stores: StoreScope;
	readonly grants: readonly ActiveGrant<TResource, TAction>[];
	readonly shares: readonly ActiveShare<TResource, TShareLevel>[];
}

/**
 * Whether a time-bounded row still applies at `now` (no end time: forever).
 *
 * **How to use:** `isLiveAt(grant.expiresAt, now)`.
 * **Where to use:** grants, shares and anything else with an optional end.
 * **Design:** Pure function (SRP); the boundary (`now < expiresAt`) is decided once.
 */
export function isLiveAt(expiresAt: EpochMs | null, now: EpochMs): boolean {
	return expiresAt === null || now < expiresAt;
}

/**
 * A held permission covers a required one: the same action on the same resource (no implied actions).
 *
 * **How to use:** `permissionSatisfies(held, required)`.
 * **Where to use:** every permission comparison.
 * **Design:** Pure function (SRP); one definition of "holds".
 */
export function permissionSatisfies<TResource extends string, TAction extends string>(
	held: PermissionPair<TResource, TAction>,
	required: PermissionPair<TResource, TAction>,
): boolean {
	return held.resource === required.resource && held.action === required.action;
}

/**
 * A permission's stable key, `ACTION:RESOURCE`.
 *
 * **How to use:** `permissionKeyOf({ action: "READ", resource: "USER" })` → `READ:USER`.
 * **Where to use:** sets and maps of permissions, cache keys.
 * **Design:** Pure function (SRP).
 */
export function permissionKeyOf(pair: { readonly action: string; readonly resource: string }): string {
	return `${pair.action}:${pair.resource}`;
}
