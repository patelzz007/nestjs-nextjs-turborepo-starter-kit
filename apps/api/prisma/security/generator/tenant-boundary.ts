import {
	derivedTenantBoundaryMode as kitDerivedTenantBoundaryMode,
	planTenantBoundaries as kitPlanTenantBoundaries,
	renderTenantBoundary as kitRenderTenantBoundary,
	type ColumnTenantBoundaryDeclaration,
	type ResolvedTenantBoundary,
	type TenantBoundary,
	type TenantBoundaryMode,
	type TenantBoundaryOptions,
	type TenantBoundaryPlan,
	type UnboundAdmission,
} from "@kit/rls";

import { tenantBoundaryPolicyName } from "../../../src/platform/infrastructure/database/database-security-names";
import type { PolicyDeclaration, PolicyRule, TableSpecificRule } from "../table-policies";
import { COLUMN_TENANT_BOUNDARIES, TENANT_BOUNDARIES } from "../tenant-boundaries";

/**
 * The product's tenant boundary (ADR 098; declarations in ../tenant-boundaries.ts), bound to `@kit/rls`: the request
 * role `app_runtime`, the boundary policy names the boot proof checks, and each of this product's rules' answer to
 * "who can it admit with no tenant bound" (tenant isolation plan, A.5).
 */

/** The role a boundary applies to: every request and system operation of the API runs as it. */
export const TENANT_BOUNDARY_ROLE = "app_runtime";

/** A boundary's policy name, spelled once for the generator and the boot proof. */
export const tenantBoundaryName: (table: string) => string = tenantBoundaryPolicyName;

/** Every rule's answer. A `Record`, so a new rule does not compile until someone decides it. */
export const UNBOUND_ADMISSION: Readonly<Record<PolicyRule | TableSpecificRule, UnboundAdmission>> = {
	system: "system",
	systemRead: "system",
	systemInsert: "system",
	systemUpdate: "system",
	systemDelete: "system",
	systemOperationWrite: "system",
	ownerOrSystem: "owner",
	systemOrOwner: "owner",
	ownerOrSystemRead: "owner",
	ownerOrSystemInsert: "owner",
	ownerOrSystemUpdate: "owner",
	ownerRead: "owner",
	tenantMemberOrSystem: "member",
	tenantMemberReadOrSystem: "member",
	systemOrTenantMember: "member",
	systemOrActiveTenantMember: "member",
	systemOrActiveTenantMemberRead: "member",
	systemOrStoreAccess: "member",
	systemOrOptionalStoreAccess: "member",
	permission: "member",
	permissionRead: "member",
	permissionInsert: "member",
	permissionUpdate: "member",
	permissionDelete: "member",
	apiKeyRead: "apiKey",
	apiKeyInsert: "apiKey",
	apiKeyUpdate: "apiKey",
	apiKeyNullableTenantRead: "apiKey",
	apiKeyNullableTenantInsert: "apiKey",
	apiKeyStoreRead: "apiKey",
	apiKeyStoreInsert: "apiKey",
	apiKeyStoreUpdate: "apiKey",
	apiKeyRewardRead: "apiKey",
	apiKeyRewardInsert: "apiKey",
	apiKeyRewardUpdate: "apiKey",
	apiKeySignupRefereeRead: "apiKey",
	apiKeySignupRefereeUpdate: "apiKey",
	apiKeyCustomerRead: "apiKey",
	readableByAll: "anyone",
	anyoneInsert: "anyone",
	triggerInsert: "trigger",
	triggerUpdate: "trigger",
	triggerOrSystemRead: "trigger",
	roleRead: "dedicatedRole",
	roleInsert: "dedicatedRole",
	roleUpdate: "dedicatedRole",
	roleDelete: "dedicatedRole",
	roleAll: "dedicatedRole",
	// One-off rules (generator/table-specific-rules.ts).
	roleCatalogueReadable: "anyone",
	rolePermissionFollowsRole: "anyone",
	shareReadable: "owner",
	storedFileReadable: "anyone",
	storedFileWritable: "owner",
	publicRewardImageFile: "anyone",
	publicRewardImageVariant: "anyone",
	fileVariantReadable: "anyone",
	fileVariantWritable: "owner",
	rewardReadable: "anyone",
	rewardEditable: "member",
	rewardScopeReadable: "anyone",
	rewardImageReadable: "anyone",
	claimMerchantReadable: "member",
	redemptionReadable: "owner",
	referralParties: "owner",
	outboxAppend: "anyone",
	webhookEventAppend: "anyone",
	tenantVisibleToMembers: "member",
	locationMember: "member",
	accessRequestReadable: "owner",
	accessRequestFile: "owner",
	apiKeySelfRead: "apiKey",
	apiKeySelfUpdate: "apiKey",
	apiKeyReferrerNotice: "apiKey",
	tenantAuditAppend: "member",
	ownTenantAuditRead: "owner",
	ownMembershipRead: "owner",
	ownMembershipScopes: "owner",
};

/** The product's boundary options. */
export const TENANT_BOUNDARY_OPTIONS: TenantBoundaryOptions<PolicyRule | TableSpecificRule> = {
	role: TENANT_BOUNDARY_ROLE,
	policyName: tenantBoundaryName,
	admission: UNBOUND_ADMISSION,
};

/** The mode a table's own rules imply. */
export function derivedTenantBoundaryMode(policies: readonly PolicyDeclaration[], hasPlatformRows: boolean): TenantBoundaryMode {
	return kitDerivedTenantBoundaryMode(policies, hasPlatformRows, TENANT_BOUNDARY_OPTIONS);
}

/** The boundary as `DROP POLICY` + `CREATE POLICY … AS RESTRICTIVE … TO app_runtime`. */
export function renderTenantBoundary(boundary: ResolvedTenantBoundary): string {
	return kitRenderTenantBoundary(boundary, TENANT_BOUNDARY_OPTIONS);
}

/** Each tenant table's boundary (or exemption), from the declarations and the table's own policies. */
export function planTenantBoundaries(
	tablePolicies: Readonly<Record<string, readonly PolicyDeclaration[]>>,
	platformRowTables: ReadonlySet<string>,
	declarations: Readonly<Record<string, TenantBoundary>> = TENANT_BOUNDARIES,
	columnBoundaries: Readonly<Record<string, ColumnTenantBoundaryDeclaration>> = COLUMN_TENANT_BOUNDARIES,
): TenantBoundaryPlan {
	return kitPlanTenantBoundaries({ tablePolicies, platformRowTables, declarations, columnBoundaries }, TENANT_BOUNDARY_OPTIONS);
}
