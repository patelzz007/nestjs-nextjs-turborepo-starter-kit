// @kit/authorization — deny by default, allow by exactly one of four paths (role, grant, share, ownership), generic
// over the product's resources, actions and share levels; the store scope a membership reaches; and the policies of
// authorization administration (privilege escalation, separation of duties, protected last holders, permission
// holders). The permission catalogue, role templates, tenant roles and every database read stay in the product — a
// test refuses any of their nouns in this package.

export {
	AllowPathNameSchema,
	DENIED,
	isLiveAt,
	permissionKeyOf,
	permissionSatisfies,
	type AccessDecision,
	type AccessFacts,
	type AccessRequest,
	type AccessTarget,
	type ActiveGrant,
	type ActiveShare,
	type AllowPathName,
	type PermissionPair,
} from "./access/access-model";
export {
	PERMISSION_GROUP_MAX_LENGTH,
	PermissionAggregate,
	type NewPermission,
	type PermissionChange,
	type PermissionModel,
	type PermissionRevision,
	type PermissionState,
} from "./aggregates/permission.aggregate";
export {
	SUPPORT_TICKET_REF_MAX_LENGTH,
	SupportAccessGrantAggregate,
	type NewSupportAccessGrant,
	type SupportAccessGrantState,
	type SupportGrantEvent,
	type SupportGrantModel,
} from "./aggregates/support-access-grant.aggregate";
export {
	OverrideEffectSchema,
	UserAuthorizationAggregate,
	type DirectPermissionGrant,
	type DirectPermissionOverride,
	type ExpiredPermissionOverride,
	type PermissionOverrideEffect,
	type RoleSyncDiff,
	type TrackedPermissionOverride,
	type UserAuthorizationChange,
	type UserAuthorizationRules,
	type UserAuthorizationState,
} from "./aggregates/user-authorization.aggregate";
export { ROLE_NAME_MAX_LENGTH, RoleAggregate, type NewRole, type RoleChange, type RoleErrors, type RoleRevision, type RoleState } from "./aggregates/role.aggregate";
export { AccessDecider, GrantAllowPath, OwnershipAllowPath, RoleAllowPath, ShareAllowPath, type AllowPath, type RecordOwnership } from "./access/allow-paths";
export { StoreScope } from "./access/store-scope";
export {
	assertProtectedRolesKeepAHolder,
	distinctPermissionPairs,
	RbacEscalationPolicy,
	resolvePermissionHolders,
	SeparationOfDutiesPolicy,
	type PermissionHolderGrants,
	type ProtectedRoleHolders,
	type RbacActor,
	type RbacPermissionPair,
	type RbacTargetAccount,
	type SeparationOfDutyRule,
} from "./policies/rbac-policies";
