import { enumerator, runtime, tables, type SystemOperationGroup } from "./definition";

/** The tenancy context's RLS-bypassing operations: tenants, members, invitations, locations, lifecycle, KYB, customer bans (A-11). */
export const TENANCY_SYSTEM_OPERATIONS = {
	"tenant.enumerate": enumerator("List active tenant ids for scheduler fan-out", tables("Tenant")),
	"tenancy.data_check": runtime(
		"CLI only (db:check-tenant-integrity): count child rows whose parent belongs to another tenant, read-only, before the composite foreign keys land",
		tables(
			"Location",
			"Membership",
			"MembershipLocationScope",
			"Reward",
			"RewardImage",
			"RewardLocationScope",
			"RewardRedemption",
			"RewardSale",
			"TenantApiKey",
			"TenantInvitationLocationScope",
			"TenantTerminal",
		),
	),
	"tenancy.default_tenant.verify": runtime("Boot check: the single-tenant DEFAULT_TENANT_ID names a live tenant", tables("Tenant")),
	"tenancy.flag_facts.read": runtime(
		"A bundle asked for a store: whether the signed-in person holds an active membership there, and (for a location) a scope that covers it (ADR 087)",
		tables("Membership", "MembershipLocationScope"),
	),
	"tenant.provision.platform_invite": runtime(
		"Provision a tenant from a platform invitation",
		tables("Role", "RolePermission", "Tenant", "TenantMerchantProfile", "TenantPlacement", "TenantLifecycleEvent", "TenantInvitation", "AuthorizationAudit", "TenantAuditLog"),
	),
	"tenant.provision.admin_merchant_invite": runtime(
		"A platform admin invites a merchant (tenant + invitation)",
		tables(
			"Role",
			"RolePermission",
			"Tenant",
			"TenantSlugHistory",
			"TenantMerchantProfile",
			"TenantPlacement",
			"TenantLifecycleEvent",
			"TenantInvitation",
			"AuthorizationAudit",
			"TenantAuditLog",
			"EmailLog",
			"OutboxEvent",
		),
	),
	"tenant.access_request.create": runtime("Record a user's request to join a tenant", tables("Membership", "TenantAccessRequest", "TenantAuditLog")),
	"tenant.access_request.review": runtime(
		"Approve (create the membership) or reject a pending access request, after the reviewer's manage-team check",
		tables("TenantAccessRequest", "Location", "Membership", "MembershipLocationScope", "Role", "TenantAuditLog"),
	),
	"tenant.context.resolve_route_key": runtime(
		"Resolve a tenant slug/id from the URL before membership is known",
		tables("Tenant", "TenantSlugHistory", "Membership", "MembershipLocationScope"),
	),
	"tenant.context.location_access": runtime("Validate the caller's access to a tenant location", tables("Location")),
	"tenant.context.resolve_membership": runtime("Resolve the caller's tenant membership context", tables("Tenant", "TenantMerchantProfile")),
	"tenant.context.list_memberships": runtime("List the caller's tenant memberships", tables("Membership", "Tenant", "TenantMerchantProfile")),
	"tenant.membership.accept": runtime(
		"Accept a team member invitation and create the membership",
		tables("TenantInvitation", "TenantInvitationLocationScope", "Tenant", "Membership", "MembershipLocationScope", "Role", "TenantAuditLog"),
	),
	"tenant.membership.roster": runtime("Read member names and emails for the team roster (users RLS is self-only); only after the manage-team check", tables("User")),
	"tenant.invitation.create": runtime(
		"Create a team member invitation",
		tables("User", "Membership", "Location", "TenantInvitation", "TenantInvitationLocationScope", "TenantAuditLog", "EmailLog", "OutboxEvent"),
	),
	"tenant.invitation.revoke": runtime("Revoke a team member invitation", tables("TenantInvitation", "TenantInvitationLocationScope", "TenantAuditLog")),
	"tenant.membership.remove_from_location": runtime(
		"Remove a team member from one location: soft-delete its location scope row (and the location role it carries)",
		tables("Membership", "MembershipLocationScope", "TenantAuditLog"),
	),
	"tenant.invitation.resolve_token": runtime(
		"Resolve a team invitation from its token",
		tables("TenantInvitation", "Tenant", "TenantInvitationLocationScope", "Location", "User", "TenantMerchantProfile"),
	),
	"tenant.invitation.accept_merchant_onboarding": runtime(
		"Complete merchant onboarding in one transaction: the new owner account (with its referral code and default role) or the existing account's name, the claimed invitation, owner membership, merchant profile, locations, activation and audit rows",
		tables(
			"User",
			"SignupReferralCode",
			"Role",
			"UserRole",
			"UserPermission",
			"PermissionAuditLog",
			"TenantInvitation",
			"TenantInvitationLocationScope",
			"Tenant",
			"Membership",
			"MembershipLocationScope",
			"TenantAuditLog",
			"TenantMerchantProfile",
			"Location",
			"TenantLifecycleEvent",
		),
	),
	"tenant.invitation.submit_onboarding_documents": runtime(
		"Consume an accepted merchant onboarding invitation's single-use document window and attach the submitted KYB evidence",
		tables("TenantInvitation", "TenantInvitationLocationScope", "TenantMerchantProfile", "Tenant", "StoredFile", "TenantKybFile", "TenantAuditLog"),
	),
	"tenant.onboarding.document_file": runtime("Stage or read a KYB file for an accepted onboarding invite on the request connection", tables("StoredFile")),
	"tenant.invitation.register_and_accept": runtime(
		"Create the invitee's account and accept their team invitation in one transaction",
		tables(
			"User",
			"SignupReferralCode",
			"Role",
			"UserRole",
			"UserPermission",
			"PermissionAuditLog",
			"TenantInvitation",
			"TenantInvitationLocationScope",
			"Tenant",
			"Membership",
			"MembershipLocationScope",
			"TenantAuditLog",
		),
	),
	"tenant.location.admin_create": runtime("A platform admin creates a tenant store location", tables("Tenant", "TenantMerchantProfile", "Location", "TenantAuditLog")),
	"tenant.location.admin_review": runtime("A platform admin approves or rejects a store location request", tables("Location", "TenantAuditLog")),
	"tenant.location.admin_list": runtime("A platform admin lists pending store location requests", tables("Location", "Tenant")),
	"tenant.merchant.admin_read": runtime(
		"A platform admin reads merchant tenants (list, detail, KYB evidence with its stored-file metadata and download) across tenants, after the LIST MERCHANT_ORG check",
		tables("Tenant", "TenantMerchantProfile", "Membership", "User", "TenantKybFile", "StoredFile", "Location"),
	),
	"tenant.location.close": runtime(
		"A merchant closes one of its locations: soft-deletes it and its member scope rows, terminals and keys in one transaction",
		tables("Location", "MembershipLocationScope", "TenantTerminal", "TenantApiKey", "TenantAuditLog"),
	),
	"tenant.lifecycle.read": runtime(
		"Read a tenant's lifecycle state, current suspension and appeals (and resolve a lifecycle route's tenant for an active member), after the route's membership or MERCHANT_ORG check",
		tables("Tenant", "TenantSlugHistory", "Membership", "TenantLifecycleEvent", "TenantSuspensionAppeal", "User"),
	),
	"tenant.lifecycle.appeal": runtime(
		"A suspended tenant's owner appeals the suspension: the PENDING appeal plus its tenant audit row, after the manage_verification check",
		tables("Tenant", "TenantSuspensionAppeal", "TenantAuditLog"),
	),
	"tenant.lifecycle.reactivate": runtime(
		"The owner reactivates a tenant pending deletion within its grace period: compare-and-set on the lifecycle state, lifecycle event and tenant audit row",
		tables("Tenant", "TenantSlugHistory", "Membership", "TenantLifecycleEvent", "TenantAuditLog"),
	),
	"tenant.membership.leave": runtime(
		"A member leaves a tenant (any membership status): soft-delete the membership and its location scope rows, with the tenant audit row",
		tables("Tenant", "TenantSlugHistory", "Membership", "MembershipLocationScope", "TenantAuditLog"),
	),
	"tenant.membership.rename_own": runtime(
		"A member renames their own membership (PATCH /members/me): lock and update the caller's own row only, read its store scope for the response, with the tenant audit row. Members hold no UPDATE on Membership (ADR 090)",
		tables("Membership", "MembershipLocationScope", "TenantAuditLog"),
	),
	"tenant.lifecycle.admin_suspend": runtime(
		"A platform admin suspends a tenant: compare-and-set on the lifecycle state, lifecycle event and tenant audit row, after the SUSPEND MERCHANT_ORG check",
		tables("Tenant", "TenantLifecycleEvent", "TenantAuditLog"),
	),
	"tenant.lifecycle.admin_ban": runtime(
		"A super admin bans a tenant and closes its pending suspension appeal: compare-and-set on the lifecycle state, lifecycle event and tenant audit row, after the super-admin check",
		tables("Tenant", "TenantLifecycleEvent", "TenantSuspensionAppeal", "TenantAuditLog"),
	),
	"tenant.lifecycle.admin_unban": runtime(
		"A super admin lifts a tenant's ban: compare-and-set on the lifecycle state, lifecycle event and tenant audit row, after the super-admin check",
		tables("Tenant", "TenantLifecycleEvent", "TenantAuditLog"),
	),
	"tenant.customer_ban.create": runtime(
		"A merchant bans the customer behind one of its redemptions at the caller's stores: the active ban plus its tenant audit row, after the manage_rewards check",
		tables("RewardRedemption", "RewardClaim", "Reward", "TenantCustomerBan", "TenantAuditLog"),
	),
	"tenant.customer_ban.lift": runtime(
		"A merchant lifts one of its customer bans (compare-and-set on the ban still being active) with its tenant audit row, after the manage_rewards check",
		tables("TenantCustomerBan", "TenantAuditLog"),
	),
	"tenant.customer_ban.read": runtime(
		"Read a tenant's customer bans with the member who made each and the redemption it was made from, after the manage_rewards check",
		tables("TenantCustomerBan", "User", "RewardRedemption", "RewardClaim", "Reward"),
	),
	"tenant.lifecycle.admin_reinstate": runtime(
		"A platform admin reinstates a suspended tenant and accepts its pending appeal, with the lifecycle event and tenant audit row, after the REACTIVATE MERCHANT_ORG check",
		tables("Tenant", "TenantLifecycleEvent", "TenantSuspensionAppeal", "TenantAuditLog"),
	),
	"tenant.lifecycle.admin_reject_appeal": runtime(
		"A platform admin rejects a tenant's pending appeal (compare-and-set on PENDING) with the tenant audit row, after the REJECT MERCHANT_ORG check",
		tables("TenantSuspensionAppeal", "TenantAuditLog"),
	),
	"tenant.kyb.admin_decide": runtime(
		"A platform admin decides a merchant's KYB review: locked compare-and-set on the merchant profile plus the tenant audit row, after the APPROVE MERCHANT_ORG check",
		tables("TenantMerchantProfile", "Tenant", "TenantAuditLog"),
	),
	"tenant.display_data.read": runtime(
		"Read tenant names and logos (and owner user ids) for display by other contexts; the caller authorized the records that reference them",
		tables("Tenant", "TenantAsset", "StoredFile", "FileVariant", "Membership"),
	),
} satisfies SystemOperationGroup;
