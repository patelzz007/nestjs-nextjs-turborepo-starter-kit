import type { SeedCoverageExemption } from "@kit/seed-coverage";

/**
 * The ONLY places `pnpm db:check-seed-coverage` (scripts/db.ts check-seed-coverage)
 * accepts an empty table or a nullable column that is NULL in every seeded row.
 *
 * The rule (docs/technical/database.md, "Seed coverage — every table, every column"): after `pnpm db:seed` every table holds rows and
 * every nullable column holds a real value in at least one row. An entry here is
 * a deliberate, reviewed exception — "we did not seed it" is never a reason;
 * seed it instead. Valid reasons are structural: the column can never hold a
 * value in a correct database (e.g. a legacy column the app only ever clears).
 *
 * `never-soft-deleted` covers the base model's soft-delete pair (`deletedAt`, `deletedBy`) of a table whose
 * rows no write path ever soft-deletes: every table carries the pair (the base model, prisma/schema.prisma), but an append-only
 * log or a row that ends through its own status column never fills it. Seeding a soft-deleted row there would
 * be data no correct database holds.
 *
 * The checker fails on a stale entry too (unknown table/column, or a gap that
 * the seed now fills), so this list can only shrink back to what is still true. The entry shape and the checker are
 * `@kit/seed-coverage`'s; this list, the soft-delete pair and the minimum rows are the API's.
 */

/** The base model's soft-delete columns a `never-soft-deleted` entry covers (`isDeleted` is NOT NULL, so never a gap). */
export const SOFT_DELETE_COLUMNS: readonly string[] = ["deletedAt", "deletedBy"];

const APPEND_ONLY_RECORD =
	"An append-only record: every row is written once and never edited or retracted, and retention (where it exists) purges whole rows — no endpoint, job or admin action soft-deletes one, so no correct database holds a soft-deleted row.";

const DELIVERY_BOOKKEEPING =
	"Delivery bookkeeping whose lifecycle is its own status and receipt columns: the retention job purges expired rows outright and nothing soft-deletes one, so no correct database holds a soft-deleted row.";

function neverSoftDeleted(table: string, reason: string): SeedCoverageExemption {
	return { kind: "never-soft-deleted", table, reason };
}

export const SEED_COVERAGE_EXEMPTIONS: readonly SeedCoverageExemption[] = [
	...[
		"AnalyticsEvent",
		"AuditLog",
		"AuthorizationAudit",
		"DataChangeLog",
		"EmailDeliveryEvent",
		"EmailLog",
		"ImpersonationAuditLog",
		"MfaRecoveryAuditLog",
		"TenantAuditLog",
		"TenantLifecycleEvent",
		"PasswordHistory",
		"RewardAuditLog",
		"PaymentEvent",
		"RetentionRun",
		"OpsRestoreDrill",
		"StatusIncidentUpdate",
	].map((table: string): SeedCoverageExemption => neverSoftDeleted(table, APPEND_ONLY_RECORD)),
	// A legal hold ends by being lifted (`liftedAt`, `liftedByUserId`: both seeded), never deleted (ADR 078).
	// An erasure request ends as CANCELLED or COMPLETED, never deleted: it is the evidence (ADR 077).
	neverSoftDeleted("AccountErasure", "An erasure request ends as cancelled or completed, never deleted: it is the evidence it was asked for and carried out."),
	neverSoftDeleted("AuditLegalHold", "A legal hold is lifted, never deleted: the record of who held what, and why, stays."),
	// Feature flags (ADR 087): overrides, groups and group members are soft-deleted (and seeded so); these never are.
	neverSoftDeleted("FeatureFlagExposure", APPEND_ONLY_RECORD),
	neverSoftDeleted("ExperimentMetricEvent", APPEND_ONLY_RECORD),
	neverSoftDeleted(
		"FlagRevision",
		"A rule revision ends through its status (superseded, rejected, expired) and is kept as the flag's change history (ADR 086/087); nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"Experiment",
		"An experiment ends through its status (stopped) and is kept with its results as the decision record; there is no delete, so nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"FeatureFlagCatalogVersion",
		"The catalogue's single version row is upserted and raised in place by every catalogue change for the deployment's whole life; nothing soft-deletes it.",
	),
	neverSoftDeleted(
		"FeatureFlagExposureDaily",
		"A derived rollup: the analytics consumer rebuilds a whole day's rows (delete and re-insert) from the exposures; no write path soft-deletes one.",
	),
	neverSoftDeleted(
		"ExperimentResult",
		"A derived projection: the analytics consumer recomputes an experiment's results from its metric events and exposures; no write path soft-deletes one.",
	),
	...[
		"DocsSyncRun",
		"GithubWebhookDelivery",
		"InboxDeadLetter",
		"InboxProcessedEvent",
		"OutboxEvent",
		"PlatformResourceIdempotencyRecord",
		"ReceivedWebhook",
		"WebhookDelivery",
		"WebhookEvent",
	].map((table: string): SeedCoverageExemption => neverSoftDeleted(table, DELIVERY_BOOKKEEPING)),
	neverSoftDeleted(
		"DataChangeGroup",
		"The change trail's per-group index, written and updated only by its trigger on DataChangeLog (itself append-only); no endpoint, job or admin action soft-deletes a group.",
	),
	neverSoftDeleted(
		"CapabilityDefinition",
		"Derived from the code's permission registry by the reference-data sync, which creates and updates capability rows but never retires one (a capability lives as long as its permission); nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"ImpersonationSession",
		"An impersonation session ends through endedAt/endedBy or its expiresAt and is kept as evidence for the impersonation audit; nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"MfaRecoveryRequest",
		"An MFA recovery request ends through its status (reviewedAt, completedAt) and is kept for the recovery audit; nothing soft-deletes one.",
	),
	neverSoftDeleted("TenantAccessRequest", "An access request ends through its status and reviewedAt, and is kept as the decision record; nothing soft-deletes one."),
	neverSoftDeleted("TenantSuspensionAppeal", "An appeal ends through its status and reviewedAt, and is kept as the decision record; nothing soft-deletes one."),
	neverSoftDeleted("MarketingConsent", APPEND_ONLY_RECORD),
	neverSoftDeleted("TenantBroadcastStrike", APPEND_ONLY_RECORD),
	neverSoftDeleted(
		"NotificationPreference",
		"A person's channel choice is one row per tenant, category and channel, switched on and off in place through enabled; nothing soft-deletes one.",
	),
	neverSoftDeleted("NotificationSchedule", "The one quiet-hours and digest row per person is created on first save and updated in place; nothing soft-deletes it."),
	neverSoftDeleted("NotificationSuppression", "A suppression ends through liftedAt and is kept as the delivery history; nothing soft-deletes one."),
	neverSoftDeleted("PushDevice", "A device ends through revokedAt (sign-out, ended session, provider rejection) and is kept for the delivery log; nothing soft-deletes one."),
	neverSoftDeleted(
		"Broadcast",
		"A broadcast ends through its status (sent, cancelled, failed) and is kept as the sender's record; there is no delete, so nothing soft-deletes one.",
	),
	neverSoftDeleted("BroadcastReport", "A report ends through its status and reviewedAt and is kept as the moderation record; nothing soft-deletes one."),
	neverSoftDeleted(
		"TenantCustomer",
		"A customer link ends through leftAt and returns with the next claim; it is kept as the tenant's customer history, and nothing soft-deletes one.",
	),
	neverSoftDeleted("TenantCustomerBan", "A ban ends through liftedAt and is kept as the merchant's history; nothing soft-deletes one."),
	neverSoftDeleted(
		"TenantInvitation",
		"An invitation ends through its status (accepted, revoked or expired via expiresAt) and is kept as the onboarding record; nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"TenantInvitationLocationScope",
		"The store scope of an invitation is written with the invitation and ends with it (through the invitation's status); the repository never removes or soft-deletes a scope row.",
	),
	neverSoftDeleted(
		"TenantMerchantProfile",
		"The merchant profile is created with its tenant and updated in place for the tenant's whole life (the tenant itself carries the soft delete); nothing soft-deletes a profile.",
	),
	neverSoftDeleted(
		"TenantSlugHistory",
		"A retired slug is history: the row keeps the old slug reserved until reservedUntil so links keep resolving; nothing edits or soft-deletes it.",
	),
	neverSoftDeleted(
		"RewardLocationScope",
		"A reward's store scope is written once with the reward (the repository only inserts scope rows); nothing removes or soft-deletes one.",
	),
	neverSoftDeleted("SupportAccessGrant", "A support access grant ends through its status, revokedAt or expiresAt and is kept as the access record; nothing soft-deletes one."),
	neverSoftDeleted(
		"TenantEncryptionKey",
		"A tenant data key is rotated (status, rotatedAt), never removed: an old key must stay to decrypt the data it wrapped, so nothing soft-deletes one.",
	),
	neverSoftDeleted("TenantPlacement", "A tenant's placement is created with its tenant and updated in place for the tenant's whole life; nothing soft-deletes one."),
	{
		kind: "empty-table",
		table: "KanbanColumn",
		reason:
			"Retired by the planning/execution column split: a database created after it never holds a shared column; only `pnpm db:kanban-convert` reads the rows an older board left, and migration 2 drops the table.",
	},
	{
		kind: "null-column",
		table: "KanbanTask",
		column: "columnId",
		reason:
			"Retired by the planning/execution column split: an item created after it sits in `planningColumnId` or `executionColumnId` and never fills this; migration 2 drops the column.",
	},
	{
		kind: "empty-table",
		table: "KanbanConversionStage",
		reason:
			"The resume markers of the one-off board conversion (`pnpm db:kanban-convert`): a board seeded in the new shape has nothing to convert, so no stage ever ran; migration 2 drops the table with the conversion.",
	},
	neverSoftDeleted(
		"KanbanPlanningColumn",
		"The planning board's columns are its fixed stages: they are renamed and reordered in place, and no endpoint or job soft-deletes a column.",
	),
	neverSoftDeleted(
		"KanbanExecutionColumn",
		"The execution board's columns are its fixed work states: they are renamed, reordered and limited in place, and no endpoint or job soft-deletes a column.",
	),
	neverSoftDeleted(
		"KanbanLevelCounter",
		"A level's key counter only ever counts up so that no key is handed out twice; removing one would reuse numbers, so nothing soft-deletes a counter.",
	),
	neverSoftDeleted(
		"KanbanTaskActivity",
		"An item's history is append-only: each row is written in the transaction of the change it records and never edited or removed (a deleted item hides its history with it).",
	),
	neverSoftDeleted(
		"KanbanTaskComment",
		"A task comment is written once and kept as the task's discussion record; no endpoint or job edits or soft-deletes one (a deleted task hides its comments with it).",
	),
	neverSoftDeleted(
		"WebAuthnChallenge",
		"A passkey ceremony's challenge ends through consumedAt or expiresAt, and the maintenance job purges stale ones outright (ADR 080); nothing soft-deletes one.",
	),
	neverSoftDeleted("TwoFactorLoginChallenge", "A login challenge ends through consumedAt or expiresAt and is kept for the sign-in audit; nothing soft-deletes one."),
	neverSoftDeleted(
		"TwoFactorPendingSetup",
		"A pending two-factor setup holds an unconfirmed secret: confirming or restarting the setup removes it outright so the secret does not linger, and nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"TenantKybFile",
		'Submitted KYB evidence is retained for the review history: a resubmission retires a link ("isActive" = false) and DELETE /files/:id refuses submitted evidence (KYB_EVIDENCE_RETAINED), so no correct database holds a soft-deleted link.',
	),
	neverSoftDeleted(
		"SignupReferralCode",
		"ADR 035: a signup referral code is never edited or retired early — history is the append of a successor row, and no endpoint, job or admin action soft-deletes a code — so no correct database holds a soft-deleted code row.",
	),
	neverSoftDeleted(
		"SignupReferral",
		"ADR 035: a signup referral is never withdrawn, swapped or cleared — there is no user, referrer or admin delete in this slice and the row is the permanent record of the account's origin — so no correct database holds a soft-deleted signup referral.",
	),
	// ── Operations console (ADR 068) ──
	...["OpsServerSample", "OpsInstanceSample", "OpsDependencySample", "LoadTestPoint", "LoadTestStepStat"].map((table: string): SeedCoverageExemption =>
		neverSoftDeleted(
			table,
			"Machine-written metric history: retention removes whole rows past their age (minutes after 7 days, hours after a year; a run's seconds with the run), and nothing soft-deletes one.",
		),
	),
	neverSoftDeleted("OpsAlert", "An alert ends through resolvedAt and is kept as the incident record; nothing soft-deletes one."),
	neverSoftDeleted("OpsSettings", "The one settings row is created on first use and updated in place for the platform's whole life; nothing soft-deletes it."),
	// Customer tiers (ADR 085).
	neverSoftDeleted(
		"CustomerTierSettings",
		"The platform's one tier-rules row is created by the first change and updated in place for the platform's whole life; nothing soft-deletes it.",
	),
	neverSoftDeleted(
		"CustomerTierStanding",
		"A customer's tier standing is updated in place by every evaluation for the customer's whole life; only account erasure removes it, as a whole row, so nothing soft-deletes one.",
	),
	neverSoftDeleted(
		"CustomerTierChange",
		"Tier history is append-only: every promotion and demotion is written once and never edited or retracted; only account erasure removes a customer's rows outright.",
	),
	neverSoftDeleted(
		"LoadTestRun",
		"A load test ends through its status and is kept as the run's record (the purge removes what it created, never the run); nothing soft-deletes one.",
	),
	// ── Enum values (P-07): only values no correct seeded database holds in that column ──
	...enumValues(
		"StoredFile",
		"storageProvider",
		["s3", "firebase"],
		"A deployment stores every file with its ONE configured provider (STORAGE_PROVIDER), and the seed writes real bytes through it; a row naming another provider would point at an object that does not exist.",
	),
	...enumValues(
		"FileVariant",
		"storageProvider",
		["s3", "firebase"],
		"Renditions are written through the deployment's ONE configured storage provider, like their file; a rendition naming another provider would point at an object that does not exist.",
	),
	...enumValues(
		"FileVariant",
		"kind",
		["ORIGINAL"],
		"ORIGINAL names the uploaded object itself, which is the StoredFile row; renditions are only the policy's sized kinds (THUMBNAIL … UHD), so no FileVariant row is ever an ORIGINAL.",
	),
	...enumValues(
		"StoredFile",
		"scanStatus",
		["CLEAN"],
		"CLEAN is only ever the verdict of a configured malware scanner; CI and local development run MALWARE_SCANNER=none, where the same pipeline records NOT_SCANNED, never CLEAN.",
	),
	...enumValues(
		"StoredFile",
		"status",
		["UPLOADED"],
		"No code path writes or reads UPLOADED: the pipeline goes PENDING → SCANNING/PROCESSING → READY/FAILED/QUARANTINED → DELETED. A dead enum value, tracked for removal in docs/history (P-07 follow-up).",
	),
	...enumValues(
		"Membership",
		"status",
		["SUSPENDED", "PENDING"],
		"The membership aggregate is only ever created ACTIVE and has no transition to SUSPENDED or PENDING (a member leaves or is removed instead); the lifecycle policy only reads them. Dead in writes, tracked for removal (P-07 follow-up).",
	),
	...enumValues(
		"KanbanChecklistItem",
		"list",
		["SUBTASKS"],
		"Retired: subtasks became items; the conversion script turned every SUBTASKS row into SUBTASK items and their steps, and the schema's second migration drops the value. No write path creates one.",
	),
	...enumValues(
		"KanbanTaskActivity",
		"field",
		["SUBTASKS"],
		"An activity's field names the checklist it changed; the SUBTASKS checklist is retired (subtasks are items, recorded as their own CREATED/MOVED rows), so no write path records a SUBTASKS field.",
	),
	...enumValues(
		"Notification",
		"category",
		["PRODUCT"],
		"No notification type in the catalogue is in the PRODUCT category (the category exists for preferences and future product-update notices), so no fan-out writes a PRODUCT notification.",
	),
	...enumValues(
		"InAppNotification",
		"category",
		["PRODUCT"],
		"An in-app row copies its notification's category, and no catalogue type is in PRODUCT, so no fan-out writes a PRODUCT in-app row.",
	),
	...enumValues(
		"NotificationSuppression",
		"channel",
		["IN_APP", "PUSH"],
		"Suppressions are written only for an address the person can stop: an email (unsubscribe) or a phone number (SMS STOP). In-app rows have no destination, and a rejected push token revokes its device instead.",
	),
	...enumValues(
		"NotificationSuppression",
		"cause",
		["COMPLAINT", "INVALID_NUMBER"],
		"Only UNSUBSCRIBED (unsubscribe link) and SMS_STOP (support) are ever written: no provider event is turned into a COMPLAINT or INVALID_NUMBER suppression yet. A real gap, logged in docs/history (P-07 finding), not seeded as fiction.",
	),
	...enumValues(
		"Broadcast",
		"category",
		["SECURITY", "TRANSACTIONAL", "OPERATIONS"],
		"A tenant broadcast is always MARKETING and a platform broadcast PRODUCT or ACCOUNT (PlatformBroadcastCategorySchema); the API refuses any other category, so no broadcast row holds one.",
	),
	...enumValues(
		"Broadcast",
		"channels",
		["SMS"],
		"Broadcasts never go by SMS (BroadcastChannelSchema: cost per message, and the channel most abused for spam); the API refuses it, so no broadcast lists SMS.",
	),
	// In-flight states: each exists only while a worker or request holds it, and a seeded one would be work nobody is doing.
	...enumValues(
		"OpsBackup",
		"status",
		["QUEUED", "RUNNING"],
		"Held only while the backup worker runs pg_dump (seconds to minutes); a seeded one would be a backup no worker is taking, and it would block the one-at-a-time backup the console starts.",
	),
	...enumValues(
		"LoadTestRun",
		"status",
		["QUEUED", "RUNNING"],
		"Held only while the load runner drives k6; a seeded one would be a run no runner is executing, and it would block the one-at-a-time run the console starts.",
	),
	...enumValues(
		"PlatformResourceIdempotencyRecord",
		"status",
		["IN_PROGRESS"],
		"The lock a request holds for the milliseconds it runs; a seeded one would be a stuck lock that refuses every retry of that key until it expires.",
	),
	...enumValues(
		"RewardClaimHold",
		"status",
		["ACTIVE"],
		"A live hold takes a unit from the reward's stock for the few minutes between asking for a claim code and claiming; a seeded one would hide a unit with no customer holding it (rewards.ts seeds only finished holds).",
	),
	...enumValues(
		"Permission",
		"scope",
		["TENANT", "RESOURCE"],
		"Catalogue permissions come from the code registry, which declares none at these scopes, and an admin-created permission is always GLOBAL (the create command has no scope); tenant and record access are separate tables (UserPermission, ResourceAcl).",
	),
	...enumValues(
		"ResourceAcl",
		"scope",
		["RESOURCE", "OWN"],
		"The only write path today is a tenant share (createShare), which leaves scope empty: a share is already about one record. These PermissionScope values belong to the retired legacy-ACL model.",
	),
	...enumValues(
		"CapabilityDefinition",
		"scope",
		["ADMIN"],
		"The capability catalogue is synced from code in two sections only, PLATFORM and MERCHANT; no capability is defined at ADMIN scope, so the sync never writes one.",
	),
	...enumValues(
		"SupportAccessGrant",
		"status",
		["PENDING_APPROVAL", "DENIED"],
		"SUPPORT_ACCESS_GRANT_LIFECYCLE marks both as entered outside the machine: nothing sets PENDING_APPROVAL any more (rows from before owner approval existed) and no command denies a grant (an unapproved grant expires).",
	),
	...enumValues(
		"MfaRecoveryAuditLog",
		"fromStatus",
		["DENIED", "COMPLETED"],
		"DENIED and COMPLETED are terminal in the recovery lifecycle (PENDING → APPROVED | DENIED, APPROVED → COMPLETED): no transition leaves them, so no audit row starts from them.",
	),
	...enumValues(
		"TenantLifecycleEvent",
		"fromState",
		["DELETED"],
		"DELETED is the lifecycle's terminal state (TENANT_LIFECYCLE): no transition leaves a deleted tenant, so no event starts from it.",
	),
	...enumValues(
		"TenantAccessRequest",
		"status",
		["CANCELLED"],
		"The access-request aggregate only decides APPROVED or REJECTED; no command cancels a request, so no row is CANCELLED. Dead in writes, tracked for removal (P-07 follow-up).",
	),
	...enumValues(
		"TenantEncryptionKey",
		"status",
		["ROTATING", "REVOKED"],
		"Data keys are only ever created ACTIVE (TenantEncryptionKeyRepository); key rotation and revocation are not built yet (a KEK re-wrap keeps the key ACTIVE), so no key holds these states.",
	),
	...enumValues(
		"TenantPlacement",
		"kind",
		["DEDICATED"],
		"Every tenant is placed SHARED (the tenant repository's default placement); a DEDICATED placement must name a tenant database that exists, and no code path provisions one yet.",
	),
	...enumValues(
		"CustomerTierStanding",
		"demotionWarningTier",
		["DIAMOND"],
		"A demotion warning names the lower tier a customer would drop to; Diamond is the top tier, so no customer can ever be warned of dropping to it.",
	),
	...enumValues(
		"EmailDeliveryEvent",
		"status",
		["pending"],
		"An event records what the provider reported, and Resend's webhooks only report sent, delivered, bounced, complained or failed (resendDeliveryStatusOf); pending is the email log's own state before any event arrives.",
	),
	...enumValues(
		"DataChangeLog",
		"operation",
		["TRUNCATE"],
		"No API path, job or seed truncates a business table: rows are soft-deleted or purged row by row, so the change trail only ever records INSERT, UPDATE and DELETE.",
	),
	...enumValues(
		"DataChangeLog",
		"actorKind",
		["UNATTRIBUTED"],
		"Every write the API, its jobs and the seed make sets app.actor; UNATTRIBUTED marks a change made outside them (a manual psql session), which a correctly seeded database never contains.",
	),
	...enumValues(
		"OutboxEvent",
		"status",
		["PENDING"],
		"The relay publishes a pending event within seconds of its commit; a seeded one would be published again by the next relay run and counted twice downstream (the seed replays only PUBLISHED events).",
	),
];

/**
 * One `enum-value` exemption per value of one column, sharing one reason.
 *
 * **How to use:** `...enumValues("StoredFile", "storageProvider", ["s3", "firebase"], reason)`.
 * **Where to use:** this list only.
 * **Design:** DRY — a column's structural reason is written once for all its values.
 */
function enumValues(table: string, column: string, values: readonly string[], reason: string): SeedCoverageExemption[] {
	return values.map((value: string): SeedCoverageExemption => ({ kind: "enum-value", table, column, value, reason }));
}
