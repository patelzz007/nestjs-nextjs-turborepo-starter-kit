// ============================================
// domain/access/access-decider.ts — deny by default, allow by exactly one of four paths (ADR 067)
// ============================================
// `@kit/authorization`'s decider, bound to this product's permission vocabulary: the paths are tried in order; the
// first that allows answers and names itself. A pure domain service — the facts and `now` are inputs.

import type { PermissionAction, PermissionResource, ShareLevel } from "@workspace/shared";

import { AccessDecider as KitAccessDecider } from "@kit/authorization";

export class AccessDecider extends KitAccessDecider<PermissionResource, PermissionAction, ShareLevel> {}
