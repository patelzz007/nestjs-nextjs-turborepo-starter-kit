// ============================================
// domain/access/access-facts.ts — what is known about the subject when deciding (ADR 067)
// ============================================
// Loaded once per decision by an infrastructure reader (Dependency Inversion: the domain declares the shape, the
// reader fills it), then handed to every allow path. The shapes are `@kit/authorization`'s, bound here to this
// product's permission vocabulary.

import type { PermissionAction, PermissionResource, ShareLevel } from "@workspace/shared";

import type { AccessFacts as KitAccessFacts, ActiveGrant as KitActiveGrant, ActiveShare as KitActiveShare } from "@kit/authorization";

export { isLiveAt } from "@kit/authorization";

/** An extra permission given to one member (or platform user) on top of their role. */
export type ActiveGrant = KitActiveGrant<PermissionResource, PermissionAction>;

/** One record shared with the member. */
export type ActiveShare = KitActiveShare<PermissionResource, ShareLevel>;

/** The subject's standing for one decision: role permissions, stores, grants and shares (live rows only). */
export type AccessFacts = KitAccessFacts<PermissionResource, PermissionAction, ShareLevel>;
