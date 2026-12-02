import { MODULE_METADATA } from "@nestjs/common/constants";
import { describe, expect, it } from "vitest";

import { describeRoutes, sent } from "../../../../../../e2e/support/controller-harness";
import { ApproveSupportAccessCommand } from "../../../application/commands/approve-support-access/approve-support-access.command";
import { AssignRoleCommand } from "../../../application/commands/assign-role/assign-role.command";
import { CreatePermissionCommand } from "../../../application/commands/create-permission/create-permission.command";
import { CreateRoleCommand } from "../../../application/commands/create-role/create-role.command";
import { GrantUserPermissionCommand } from "../../../application/commands/grant-user-permission/grant-user-permission.command";
import { RemovePermissionCommand } from "../../../application/commands/remove-permission/remove-permission.command";
import { RemoveRoleCommand } from "../../../application/commands/remove-role/remove-role.command";
import { RequestSupportAccessCommand } from "../../../application/commands/request-support-access/request-support-access.command";
import { RestorePermissionCommand } from "../../../application/commands/restore-permission/restore-permission.command";
import { RestoreRoleCommand } from "../../../application/commands/restore-role/restore-role.command";
import { RevisePermissionCommand } from "../../../application/commands/revise-permission/revise-permission.command";
import { ReviseRoleCommand } from "../../../application/commands/revise-role/revise-role.command";
import { RevokeSupportAccessCommand } from "../../../application/commands/revoke-support-access/revoke-support-access.command";
import { RevokeUserPermissionCommand } from "../../../application/commands/revoke-user-permission/revoke-user-permission.command";
import { SyncRolePermissionsCommand } from "../../../application/commands/sync-role-permissions/sync-role-permissions.command";
import { SyncUserPermissionsCommand } from "../../../application/commands/sync-user-permissions/sync-user-permissions.command";
import { SyncUserRolesCommand } from "../../../application/commands/sync-user-roles/sync-user-roles.command";
import { UnassignRoleCommand } from "../../../application/commands/unassign-role/unassign-role.command";
import { DecideAuthorizationQuery } from "../../../application/queries/decide-authorization/decide-authorization.query";
import { PreviewRoleAssignmentQuery } from "../../../application/queries/preview-role-assignment/preview-role-assignment.query";
import { ValidateRoleAssignmentQuery } from "../../../application/queries/validate-role-assignment/validate-role-assignment.query";
import { AuthorizationCatalogSyncBootstrap } from "../../jobs/authorization-catalog-sync.bootstrap";
import { AuditController } from "../audit.controller";
import { AuthorizationDecisionsController } from "../authorization-decisions.controller";
import { AuthorizationHttpModule } from "../authorization-http.module";
import { CapabilitiesCatalogController } from "../capabilities-catalog.controller";
import { PermissionsController } from "../permissions.controller";
import { RolesController } from "../roles.controller";
import { SupportAccessController, TenantSupportAccessController } from "../support-access.controller";
import { TenantAccessController } from "../tenant-access.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "admin-1" };
const QUERY = { page: 1 };
const ID = "0199d0c0-0000-7000-8000-0000000000a1";
const USER_ID = "0199d0c0-0000-7000-8000-0000000000a2";
const ROLE_ID = "0199d0c0-0000-7000-8000-0000000000a3";
const PERMISSION_ID = "0199d0c0-0000-7000-8000-0000000000a4";
const TENANT_SLUG = "brew-and-bean";
const SCOPE = { actor: ACTOR, tenantSlug: TENANT_SLUG };
const OK = { ok: true };

describeRoutes(PermissionsController, "controller", [
	{ handler: "list", args: [ACTOR, QUERY], calls: "listPermissions", with: [ACTOR, QUERY] },
	{
		handler: "create",
		args: [ACTOR, { action: "READ", resource: "REPORT", description: "Read reports", group: "Reports" }],
		calls: "execute",
		with: [sent(CreatePermissionCommand, { actor: ACTOR, input: { action: "READ", resource: "REPORT", description: "Read reports", group: "Reports" } })],
	},
	{ handler: "detail", args: [ACTOR, ID], calls: "getPermission", with: [ACTOR, ID] },
	{
		handler: "update",
		args: [ACTOR, ID, { description: "Read every report", group: "Reports" }],
		calls: "execute",
		with: [sent(RevisePermissionCommand, { actor: ACTOR, permissionId: ID, revision: { description: "Read every report", group: "Reports" } })],
	},
	{ handler: "update", args: [ACTOR, ID, {}], calls: "execute", with: [sent(RevisePermissionCommand, { actor: ACTOR, permissionId: ID, revision: {} })] },
	{
		handler: "remove",
		args: [ACTOR, ID],
		calls: "execute",
		with: [sent(RemovePermissionCommand, { actor: ACTOR, permissionId: ID })],
		replies: { message: "Permission deleted successfully" },
	},
	{ handler: "restore", args: [ACTOR, ID], calls: "execute", with: [sent(RestorePermissionCommand, { actor: ACTOR, permissionId: ID })] },
	{ handler: "listGroups", args: [ACTOR], calls: "listPermissionGroups", with: [ACTOR] },
	{
		handler: "checkPermission",
		args: [{ userId: USER_ID, action: "READ", resource: "REPORT" }],
		calls: "check",
		with: [{ userId: USER_ID, action: "READ", resource: "REPORT" }],
	},
	{
		handler: "grantToUser",
		args: [ACTOR, { userId: USER_ID, permissionId: PERMISSION_ID, effect: "DENY", expiresAt: null }],
		calls: "execute",
		with: [sent(GrantUserPermissionCommand, { actor: ACTOR, input: { userId: USER_ID, permissionId: PERMISSION_ID, effect: "DENY", expiresAt: null } })],
		replies: { message: "Permission granted to user successfully" },
	},
	{
		handler: "grantToUser",
		args: [ACTOR, { userId: USER_ID, permissionId: PERMISSION_ID }],
		calls: "execute",
		with: [sent(GrantUserPermissionCommand, { actor: ACTOR, input: { userId: USER_ID, permissionId: PERMISSION_ID, effect: "ALLOW", expiresAt: undefined } })],
		replies: { message: "Permission granted to user successfully" },
	},
	{
		handler: "revokeFromUser",
		args: [ACTOR, { userId: USER_ID, permissionId: PERMISSION_ID }],
		calls: "execute",
		with: [sent(RevokeUserPermissionCommand, { actor: ACTOR, input: { userId: USER_ID, permissionId: PERMISSION_ID } })],
		replies: { message: "Permission revoked from user" },
	},
	{
		handler: "syncUserPermissions",
		args: [ACTOR, { userId: USER_ID, permissionIds: [PERMISSION_ID] }],
		calls: "execute",
		with: [sent(SyncUserPermissionsCommand, { actor: ACTOR, input: { userId: USER_ID, permissionIds: [PERMISSION_ID] } })],
		replies: { message: "User permissions synced successfully" },
	},
]);

describeRoutes(RolesController, "controller", [
	{ handler: "list", args: [ACTOR, QUERY], calls: "listRoles", with: [ACTOR, QUERY] },
	{
		handler: "create",
		args: [ACTOR, { name: "Auditor", description: "Reads the audit log" }],
		calls: "execute",
		with: [sent(CreateRoleCommand, { actor: ACTOR, input: { name: "Auditor", description: "Reads the audit log" } })],
	},
	{
		handler: "assignRoleToUser",
		args: [ACTOR, { userId: USER_ID, roleId: ROLE_ID }],
		calls: "execute",
		with: [sent(AssignRoleCommand, { actor: ACTOR, input: { userId: USER_ID, roleId: ROLE_ID } })],
		replies: { message: "Role assigned to user successfully" },
	},
	{
		handler: "removeRoleFromUser",
		args: [ACTOR, { userId: USER_ID, roleId: ROLE_ID }],
		calls: "execute",
		with: [sent(UnassignRoleCommand, { actor: ACTOR, input: { userId: USER_ID, roleId: ROLE_ID } })],
		replies: { message: "Role removed from user successfully" },
	},
	{
		handler: "syncUserRoles",
		args: [ACTOR, { userId: USER_ID, roleIds: [ROLE_ID] }],
		calls: "execute",
		with: [sent(SyncUserRolesCommand, { actor: ACTOR, input: { userId: USER_ID, roleIds: [ROLE_ID] } })],
		replies: { message: "User roles synced successfully" },
	},
	{ handler: "detail", args: [ACTOR, ROLE_ID], calls: "getRole", with: [ACTOR, ROLE_ID] },
	{
		handler: "update",
		args: [ACTOR, ROLE_ID, { name: "Auditor", description: "Reads the audit log", isActive: false }],
		calls: "execute",
		with: [sent(ReviseRoleCommand, { actor: ACTOR, roleId: ROLE_ID, revision: { name: "Auditor", description: "Reads the audit log", isActive: false } })],
	},
	{ handler: "update", args: [ACTOR, ROLE_ID, {}], calls: "execute", with: [sent(ReviseRoleCommand, { actor: ACTOR, roleId: ROLE_ID, revision: {} })] },
	{
		handler: "remove",
		args: [ACTOR, ROLE_ID],
		calls: "execute",
		with: [sent(RemoveRoleCommand, { actor: ACTOR, roleId: ROLE_ID })],
		replies: { message: "Role deleted successfully" },
	},
	{
		handler: "syncPermissions",
		args: [ACTOR, ROLE_ID, { permissionIds: [PERMISSION_ID] }],
		calls: "execute",
		with: [sent(SyncRolePermissionsCommand, { actor: ACTOR, roleId: ROLE_ID, permissionIds: [PERMISSION_ID] })],
		replies: { message: "Role permissions synced successfully" },
	},
	{ handler: "restore", args: [ACTOR, ROLE_ID], calls: "execute", with: [sent(RestoreRoleCommand, { actor: ACTOR, roleId: ROLE_ID })] },
	{
		handler: "validateAssignment",
		args: [ACTOR, ROLE_ID, { userId: USER_ID, roleIds: [ROLE_ID] }],
		calls: "execute",
		with: [sent(ValidateRoleAssignmentQuery, { actor: ACTOR, proposal: { userId: USER_ID, roleIds: [ROLE_ID] } })],
	},
	{
		handler: "preview",
		args: [ACTOR, { userId: USER_ID, roleIds: [ROLE_ID] }],
		calls: "execute",
		with: [sent(PreviewRoleAssignmentQuery, { actor: ACTOR, proposal: { userId: USER_ID, roleIds: [ROLE_ID] } })],
	},
]);

describeRoutes(SupportAccessController, "controller", [
	{ handler: "list", args: [ACTOR, QUERY], calls: "listGrants", with: [ACTOR, QUERY] },
	{
		handler: "requestGrant",
		args: [ACTOR, { tenantId: "org-1", reason: "Investigate a stuck claim" }],
		calls: "execute",
		with: [sent(RequestSupportAccessCommand, { actor: ACTOR, input: { tenantId: "org-1", reason: "Investigate a stuck claim" } })],
	},
	{
		handler: "approve",
		args: [ACTOR, ID],
		calls: "execute",
		with: [sent(ApproveSupportAccessCommand, { actor: ACTOR, grantId: ID })],
		replies: { message: "Support access approved" },
	},
	{
		handler: "revoke",
		args: [ID, ACTOR],
		calls: "execute",
		with: [sent(RevokeSupportAccessCommand, { actor: ACTOR, grantId: ID })],
		replies: { message: "Support access revoked" },
	},
]);

describeRoutes(TenantSupportAccessController, "controller", [
	{ handler: "list", args: [ACTOR, { tenantSlug: TENANT_SLUG }], calls: "listTenantGrants", with: [ACTOR, { tenantSlug: TENANT_SLUG }] },
]);

describeRoutes(TenantAccessController, "controller", [
	{ handler: "roles", args: [ACTOR, TENANT_SLUG], calls: "listRoles", with: [SCOPE] },
	{ handler: "createRole", args: [ACTOR, TENANT_SLUG, { name: "Cashier" }], calls: "createRole", with: [SCOPE, { name: "Cashier" }] },
	{ handler: "updateRole", args: [ACTOR, TENANT_SLUG, ROLE_ID, { name: "Head cashier" }], calls: "updateRole", with: [SCOPE, ROLE_ID, { name: "Head cashier" }] },
	{ handler: "deleteRole", args: [ACTOR, TENANT_SLUG, ROLE_ID], calls: "deleteRole", with: [SCOPE, ROLE_ID], replies: OK },
	{ handler: "holders", args: [ACTOR, TENANT_SLUG, ROLE_ID], calls: "roleHolders", with: [SCOPE, ROLE_ID] },
	{ handler: "reassign", args: [ACTOR, TENANT_SLUG, ROLE_ID, { toRoleId: ID }], calls: "reassignHolders", with: [SCOPE, ROLE_ID, { toRoleId: ID }], replies: OK },
	{ handler: "resetRole", args: [ACTOR, TENANT_SLUG, ROLE_ID], calls: "resetRole", with: [SCOPE, ROLE_ID] },
	{ handler: "member", args: [ACTOR, TENANT_SLUG, ID], calls: "memberAccess", with: [SCOPE, ID] },
	{ handler: "changeMemberRole", args: [ACTOR, TENANT_SLUG, ID, { roleId: ROLE_ID }], calls: "changeMemberRole", with: [SCOPE, ID, ROLE_ID], replies: OK },
	{ handler: "removeMember", args: [ACTOR, TENANT_SLUG, ID], calls: "removeMember", with: [SCOPE, ID], replies: OK },
	{ handler: "grants", args: [ACTOR, TENANT_SLUG, ID], calls: "listGrants", with: [SCOPE, ID] },
	{ handler: "grant", args: [ACTOR, TENANT_SLUG, ID, { permissionId: PERMISSION_ID }], calls: "grant", with: [SCOPE, ID, { permissionId: PERMISSION_ID }] },
	{ handler: "revokeGrant", args: [ACTOR, TENANT_SLUG, ID], calls: "revokeGrant", with: [SCOPE, ID], replies: OK },
	{ handler: "shares", args: [ACTOR, TENANT_SLUG], calls: "listShares", with: [SCOPE] },
	{ handler: "share", args: [ACTOR, TENANT_SLUG, { locationId: ID }], calls: "share", with: [SCOPE, { locationId: ID }] },
	{ handler: "unshare", args: [ACTOR, TENANT_SLUG, ID], calls: "unshare", with: [SCOPE, ID], replies: OK },
]);

describeRoutes(AuditController, "controller", [{ handler: "list", args: [ACTOR, QUERY], calls: "list", with: [ACTOR, QUERY] }]);

describeRoutes(CapabilitiesCatalogController, "controller", [{ handler: "listCatalog", args: [{ scope: "TENANT" }], calls: "getCatalog", with: ["TENANT"] }]);

describeRoutes(AuthorizationDecisionsController, "controller", [
	{
		handler: "decide",
		args: [ACTOR, { checks: [{ action: "READ", resource: "REPORT" }] }],
		calls: "execute",
		with: [sent(DecideAuthorizationQuery, { actor: ACTOR, checks: [{ action: "READ", resource: "REPORT" }] })],
	},
	{ handler: "explain", args: [ACTOR, { action: "READ", resource: "REPORT" }], calls: "explain", with: [ACTOR, { action: "READ", resource: "REPORT" }] },
]);

describe("AuthorizationHttpModule", () => {
	it("serves every authorization controller and syncs the catalog at boot", () => {
		expect(Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, AuthorizationHttpModule)).toEqual([
			RolesController,
			PermissionsController,
			AuditController,
			CapabilitiesCatalogController,
			AuthorizationDecisionsController,
			SupportAccessController,
			TenantSupportAccessController,
			TenantAccessController,
		]);
		expect(Reflect.getMetadata(MODULE_METADATA.PROVIDERS, AuthorizationHttpModule)).toEqual([AuthorizationCatalogSyncBootstrap]);
	});
});
