import { assertProtectedRolesKeepAHolder as kitAssertProtectedRolesKeepAHolder, type ProtectedRoleHolders } from "@kit/authorization";

import { ProtectedRoleWithoutHolderError } from "../errors/authorization.errors";

export type { ProtectedRoleHolders } from "@kit/authorization";

/**
 * After removing `removedRoleIds` from someone, every protected system role among them must still have an active
 * holder (`LAST_HOLDER_PROTECTED_ROLE_NAMES`). The counts are read after the write, inside the RBAC lock, so no
 * concurrent change can remove the last other holder in between. `@kit/authorization`'s rule with this product's error.
 */
export function assertProtectedRolesKeepAHolder(removedRoleIds: readonly string[], protectedRoles: readonly ProtectedRoleHolders[]): void {
	kitAssertProtectedRolesKeepAHolder(removedRoleIds, protectedRoles, (roleName: string): Error => new ProtectedRoleWithoutHolderError(roleName));
}
