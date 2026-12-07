import { runtime, tables, type SystemOperationGroup } from "./definition";

/** The authorization context's RLS-bypassing operations: RBAC, the capability catalog, access decisions, support access (A-11). */
export const AUTHORIZATION_SYSTEM_OPERATIONS = {
	"authorization.capability_catalog.sync": runtime(
		"API boot: converge the PLATFORM capability definitions to the permission catalog — creates missing rows and corrects changed ones, writes nothing else",
		tables("CapabilityDefinition", "Permission"),
	),
	"authorization.capability_catalog.read": runtime("Read the capability catalog for an authenticated caller", tables("CapabilityDefinition")),
	"authorization.permission_registry.sync": runtime(
		"API boot: insert missing code-registry permissions and correct changed metadata (registry → database only, never deletes), under the catalog-sync advisory lock",
		tables("Permission"),
	),
	"reference_data.sync": runtime(
		"CLI/seed only (db:sync-reference-data): converge the platform reference data — permission catalog, system roles, their grants and the merchant capability catalog — one section per transaction, with an audit row per change",
		tables("Permission", "Role", "RolePermission", "CapabilityDefinition", "PermissionAuditLog"),
	),
	"authorization.rbac.mutate": runtime(
		"One RBAC change (roles, permissions, assignments) with its session revocation and permission audit row, in one transaction — only after the route permission + privilege-escalation checks; catalog tables are bypass-write",
		tables("Role", "RolePermission", "Permission", "UserRole", "UserPermission", "User", "Membership", "MembershipLocationScope", "PermissionAuditLog", "RefreshToken"),
	),
	"authorization.rbac.inspect": runtime(
		"Read a target user's role assignments and direct grants (own-row RLS) for an RBAC preview or conflict check — only after the route permission check",
		tables("UserRole", "Role", "RolePermission", "Permission", "UserPermission", "Membership", "MembershipLocationScope"),
	),
	"authorization.permission_holders.read": runtime(
		"Read who holds one platform permission (role grants down the role hierarchy, location roles, live direct overrides, SuperAdmins; active accounts only) for another context's picker or check — only after that context's route permission check",
		tables("User", "UserRole", "Role", "RolePermission", "Permission", "UserPermission", "Membership", "MembershipLocationScope"),
	),
	"authorization.rbac.catalog.read": runtime(
		"Read the role and permission catalog for the admin lists — only after the ROLE or PERMISSION permission check",
		tables("Role", "Permission"),
	),
	"authorization.health.system_roles": runtime("Readiness: every platform role the code depends on exists as a live system role", tables("Role")),
	"authorization.audit_log.read": runtime(
		"Read the bypass-only permission_audit_logs table for the admin audit viewer — only after the AUDIT_LOG:READ check",
		tables("PermissionAuditLog"),
	),
	"authorization.access.facts": runtime(
		"Read what one decision needs: the caller's role permissions, stores, grants and shares (or an approved support grant), and who owns the record in question (ADR 067)",
		tables(
			"Membership",
			"MembershipLocationScope",
			"Location",
			"Role",
			"RolePermission",
			"Permission",
			"UserRole",
			"UserPermission",
			"ResourceAcl",
			"SupportAccessGrant",
			"User",
			"RewardClaim",
		),
	),
	"authorization.tenant_access.write": runtime(
		"Administer a tenant's own access after the decision service allowed it: its roles, members' roles, grants and shares, with their audit rows (ADR 067)",
		tables(
			"User",
			"Tenant",
			"Role",
			"RolePermission",
			"Permission",
			"Membership",
			"MembershipLocationScope",
			"Location",
			"UserPermission",
			"ResourceAcl",
			"Reward",
			"RewardLocationScope",
			"TenantAuditLog",
		),
	),
	"authorization.superadmin_bypass.audit": runtime("Record that a superadmin skipped the route permission check", tables("PermissionAuditLog")),
	"support_access.grant": runtime("Create a support access grant", tables("Tenant", "SupportAccessGrant", "TenantAuditLog")),
	"support_access.approve": runtime(
		"A tenant OWNER approves a pending support access grant (bypass-write table) — the tenant comes from the grant record and the owner membership is verified in the same transaction",
		tables("Membership", "User", "SupportAccessGrant", "TenantAuditLog"),
	),
	"support_access.revoke": runtime("Revoke a support access grant", tables("SupportAccessGrant", "TenantAuditLog")),
	"support_access.verify": runtime("Verify an active support access grant", tables("SupportAccessGrant")),
	"support_access.admin_read": runtime(
		"List support access grants with their tenants and people for a platform SuperAdmin, after the READ USER check",
		tables("SupportAccessGrant", "Tenant", "User"),
	),
	"support_access.tenant_read": runtime(
		"List one tenant's support access grants for its active owner (the owner check runs in the same read)",
		tables("SupportAccessGrant", "Tenant", "TenantSlugHistory", "Membership", "User"),
	),
	"maintenance.support_access_expiry": runtime(
		"Maintenance: mark non-terminal support access grants past their expiry EXPIRED (compare-and-set on the loaded status)",
		tables("SupportAccessGrant"),
	),
	"maintenance.permission_expiry": runtime("Cron: revoke expired temporary permissions", tables("UserPermission", "User", "UserRole", "PermissionAuditLog", "RefreshToken")),
	"maintenance.audit_log_retention": runtime("Cron: purge permission audit rows past retention", tables("PermissionAuditLog")),
	"maintenance.authorization_change_sweep": runtime(
		"Every instance, every few seconds: read the recent User.authorizationChangedAt stamps to drop cached authorization an after-commit invalidation missed",
		tables("User"),
	),
} satisfies SystemOperationGroup;
