import type { PrismaTableModel } from "@kit/rls";

/**
 * RLS manifest index — single source for drift checks and contributor docs.
 * Every Prisma model (its table is named exactly like the model) appears in exactly one profile below.
 */

export type RlsManifestProfile =
	| "ownership"
	| "rbac_catalog"
	| "tenant"
	| "location"
	| "bypass_only"
	| "geo_reference"
	| "user_identity"
	| "append_log"
	| "file_derived"
	| "product_catalog"
	| "kanban_board"
	| "reward_user";

export const RLS_MANIFEST_PROFILES: Readonly<Record<RlsManifestProfile, readonly string[]>> = {
	ownership: [
		"RefreshToken",
		"PasswordResetToken",
		"MagicLinkToken",
		"SocialIdentity",
		"PasswordHistory",
		"BackupCode",
		"TwoFactorPendingSetup",
		"TwoFactorLoginChallenge",
		"WebAuthnCredential",
		"WebAuthnChallenge",
		"MfaRecoveryRequest",
		"UserAvatar",
		"GithubAccountLink",
		"UserPreference",
		"AccountErasure",
		"InAppNotification",
		"NotificationPreference",
		"NotificationSchedule",
		"PushDevice",
	],
	rbac_catalog: ["Role", "Permission", "CapabilityDefinition", "RolePermission", "UserRole", "UserPermission"],
	tenant: [
		"Tenant",
		"TenantSlugHistory",
		"Location",
		"Membership",
		"MembershipLocationScope",
		"TenantMerchantProfile",
		"TenantInvitation",
		"TenantInvitationLocationScope",
		"TenantAccessRequest",
		"TenantSuspensionAppeal",
		"TenantCustomerBan",
		"TenantAuditLog",
		"TenantLifecycleEvent",
		"TenantPlacement",
		"SupportAccessGrant",
		"TenantEncryptionKey",
		"StoredFile",
		"TenantAsset",
		"TenantKybFile",
		"Reward",
		"RewardLocationScope",
		"RewardAudienceMember",
		"PaymentIntent",
		"PaymentEvent",
		"RewardImage",
		"RewardAuditLog",
		"ResourceAcl",
		"TenantCustomer",
		"Broadcast",
		"BroadcastReport",
		"WebhookEndpoint",
		"WebhookDelivery",
	],
	location: ["TenantTerminal", "TenantApiKey"],
	bypass_only: [
		"EmailDeliveryEvent",
		"OutboxEvent",
		"AnalyticsEvent",
		"InboxProcessedEvent",
		"InboxDeadLetter",
		"AuditLog",
		"DataChangeLog",
		"DataChangeGroup",
		"AuditLegalHold",
		"RetentionRun",
		"PlatformResourceIdempotencyRecord",
		"PermissionAuditLog",
		"AuthorizationAudit",
		"ImpersonationSession",
		"MfaRecoveryAuditLog",
		"ProductImage",
		"GithubWebhookSubscription",
		"GithubWebhookDelivery",
		"ReceivedWebhook",
		"DocsSyncRun",
		"WebhookEvent",
		"OpsServer",
		"OpsServerSample",
		"OpsInstanceSample",
		"OpsDependencySample",
		"OpsAlert",
		"OpsSettings",
		"SocialSignInAttempt",
		"OpsBackup",
		"OpsRestoreDrill",
		"StatusIncident",
		"SavedListView",
		"FeatureFlagCatalogVersion",
		"FeatureFlagKillSwitch",
		"FlagRevision",
		"FeatureFlagOverride",
		"FlagGroup",
		"FlagGroupMember",
		"FeatureFlagExposure",
		"FeatureFlagExposureDaily",
		"Experiment",
		"ExperimentMetricEvent",
		"ExperimentResult",
		"StatusIncidentUpdate",
		"LoadTestRun",
		"LoadTestPoint",
		"LoadTestStepStat",
		"Notification",
		"NotificationDelivery",
		"NotificationSuppression",
		"TenantBroadcastStrike",
		"TenantRateLimitOverride",
		"CustomerTierSettings",
	],
	geo_reference: ["Region", "Subregion", "Country", "State", "City"],
	user_identity: ["User"],
	append_log: ["EmailLog", "ImpersonationAuditLog", "MarketingConsent"],
	file_derived: ["FileVariant"],
	product_catalog: ["Product", "SampleCategory"],
	kanban_board: [
		"KanbanColumn",
		"KanbanPlanningColumn",
		"KanbanExecutionColumn",
		"KanbanLevelCounter",
		"KanbanConversionStage",
		"KanbanTask",
		"KanbanTaskComment",
		"KanbanTaskAttachment",
		"KanbanChecklistItem",
		"KanbanTaskWatcher",
		"KanbanTaskLink",
		"KanbanTaskActivity",
	],
	reward_user: [
		"RewardClaim",
		"RewardRedemption",
		"RewardSale",
		"RewardReferral",
		"SignupReferralCode",
		"SignupReferral",
		"RewardOtpChallenge",
		"RewardClaimHold",
		"RewardLegalAcceptance",
		"RewardNotification",
		"CustomerTierStanding",
		"CustomerTierChange",
	],
};

export interface RlsManifestDriftReport {
	readonly missingFromManifest: readonly string[];
	readonly unknownManifestTables: readonly string[];
	readonly tenantModelsMissingManifest: readonly string[];
	readonly locationProfileMismatch: readonly string[];
	readonly manifestNotInRlsSql: readonly string[];
}

export function listAllManifestTables(): string[] {
	const tables: string[] = [];
	for (const profile of Object.values(RLS_MANIFEST_PROFILES)) {
		tables.push(...profile);
	}
	return tables;
}

function isRlsManifestProfile(key: string): key is RlsManifestProfile {
	return Object.hasOwn(RLS_MANIFEST_PROFILES, key);
}

export function buildManifestTableToProfileMap(): Map<string, RlsManifestProfile> {
	const map = new Map<string, RlsManifestProfile>();
	for (const profile of Object.keys(RLS_MANIFEST_PROFILES)) {
		if (!isRlsManifestProfile(profile)) {
			continue;
		}
		for (const table of RLS_MANIFEST_PROFILES[profile]) {
			map.set(table, profile);
		}
	}
	return map;
}

export function computeRlsManifestDrift(input: {
	readonly prismaModels: readonly PrismaTableModel[];
	readonly manifestTables: readonly string[];
	readonly rlsEnabledTables: ReadonlySet<string>;
}): RlsManifestDriftReport {
	const manifestSet = new Set(input.manifestTables);
	const prismaTableSet = new Set(input.prismaModels.map((m) => m.tableName));
	const profileMap = buildManifestTableToProfileMap();

	const missingFromManifest: string[] = [];
	const tenantModelsMissingManifest: string[] = [];
	const locationProfileMismatch: string[] = [];

	for (const model of input.prismaModels) {
		if (!manifestSet.has(model.tableName)) {
			missingFromManifest.push(model.tableName);
		}
		if (model.hasTenantId && !manifestSet.has(model.tableName)) {
			tenantModelsMissingManifest.push(model.tableName);
		}
		const profile = profileMap.get(model.tableName);
		const locationScopeJunctionTables: readonly string[] = ["RewardLocationScope", "TenantInvitationLocationScope", "MembershipLocationScope"];
		if (model.hasRequiredLocationId && profile !== "location" && profile !== "tenant" && !locationScopeJunctionTables.includes(model.tableName)) {
			locationProfileMismatch.push(`${model.tableName} (expected location or tenant profile)`);
		}
		if (profile === "location" && !model.hasRequiredLocationId && !model.hasOptionalLocationId) {
			locationProfileMismatch.push(`${model.tableName} (manifest location but schema has no "locationId")`);
		}
	}

	const unknownManifestTables: string[] = [];
	for (const table of manifestSet) {
		if (!prismaTableSet.has(table)) {
			unknownManifestTables.push(table);
		}
	}

	const manifestNotInRlsSql: string[] = [];
	for (const table of manifestSet) {
		if (!input.rlsEnabledTables.has(table)) {
			manifestNotInRlsSql.push(table);
		}
	}

	const sort = (items: string[]): string[] => [...items].sort((a, b) => a.localeCompare(b));

	return {
		missingFromManifest: sort(missingFromManifest),
		unknownManifestTables: sort(unknownManifestTables),
		tenantModelsMissingManifest: sort(tenantModelsMissingManifest),
		locationProfileMismatch: sort(locationProfileMismatch),
		manifestNotInRlsSql: sort(manifestNotInRlsSql),
	};
}
