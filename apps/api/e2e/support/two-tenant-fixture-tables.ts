import type { Prisma } from "@prisma/client";

// ── The two-tenant fixture's rows in every other tenant table (tenant isolation plan, part E.2) ──
// The isolation sweep (e2e/rls/cross-tenant-isolation.e2e-spec.ts) compares what tenant A's people see of
// tenant B's rows. A tenant table with no tenant B row proves nothing ("no leak" of nothing), and the insert
// sweep copies one of tenant A's rows into tenant B, so every tenant table gets one row per tenant here, with
// every column that means something for that row filled. Written with `createMany({ skipDuplicates: true })`:
// several tables are append-only (no UPDATE for the runtime role), so a second seed writes nothing rather
// than rewriting the same values.

/** The fixture's fixed clock, shared with two-tenant-fixture.ts. */
const EPOCH = 1_700_000_000_000n;

/** One day in milliseconds, for timestamps that must follow `EPOCH`. */
const DAY_MS = 86_400_000n;

/** Past any test clock: grants, keys and holds that must still be in force when a test runs. */
const FAR_FUTURE = 4_102_444_800_000n;

/** The fixed id space for these rows: `019b76da-a810-7000-8002-<side><10 digits>`, apart from two-tenant-fixture.ts's. */
const ID_PREFIX = "019b76da-a810-7000-8002-";

/** How many digits follow the side code in an id (a uuid's last group is 12 hex digits: 2 for the side, 10 here). */
const ID_SEQUENCE_DIGITS = 10;

const BASE = Object.freeze({
	createdAt: EPOCH,
	createdBy: null,
	updatedAt: EPOCH,
	updatedBy: null,
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
});

/** The rows of one tenant the new rows hang off, all seeded by two-tenant-fixture.ts first. */
export interface FixtureTenantSide {
	/** Two hex digits naming the side in its ids (`0a`, `0b`). */
	readonly idCode: string;
	/** A short lowercase label for unique text columns (`a`, `b`). */
	readonly label: string;
	readonly tenantId: string;
	readonly locationId: string;
	readonly ownerUserId: string;
	readonly ownerMembershipId: string;
	/** A DRAFT reward of this tenant: scopes, audience and images hang off it without touching the published ones. */
	readonly draftRewardId: string;
	readonly redemptionId: string;
	/** The customer who claims from both tenants. */
	readonly customerUserId: string;
	/** The platform administrator who places holds and reviews requests. */
	readonly platformUserId: string;
}

/** The fixed id of this side's row number `sequence`. */
function sideId(side: FixtureTenantSide, sequence: number): string {
	return `${ID_PREFIX}${side.idCode}${String(sequence).padStart(ID_SEQUENCE_DIGITS, "0")}`;
}

/** Row numbers, one per table (and per row where a table gets two), so each id is stable across runs. */
const ROW = Object.freeze({
	storedFileLogo: 1,
	storedFileKyb: 2,
	storedFileReward: 3,
	tenantAsset: 4,
	tenantKybFile: 5,
	kybSubmission: 6,
	rewardImage: 7,
	rewardLocationScope: 8,
	rewardAudienceMember: 9,
	rewardAuditLog: 10,
	tenantApiKey: 11,
	tenantTerminal: 12,
	invitation: 13,
	invitationScope: 14,
	broadcast: 15,
	broadcastReport: 16,
	broadcastStrike: 17,
	notification: 18,
	notificationDelivery: 19,
	inAppNotification: 20,
	paymentIntent: 21,
	paymentEvent: 22,
	webhookEndpoint: 23,
	webhookEvent: 24,
	webhookDelivery: 25,
	auditLog: 26,
	tenantAuditLog: 27,
	authorizationAudit: 28,
	legalHold: 30,
	featureFlagOverride: 31,
	marketingConsent: 32,
	resourceAcl: 33,
	userPermission: 34,
	supportAccessGrant: 35,
	accessRequest: 36,
	tenantCustomer: 37,
	customerBan: 38,
	encryptionKey: 39,
	lifecycleEvent: 40,
	merchantProfile: 41,
	placement: 42,
	rateLimitOverride: 43,
	slugHistory: 44,
	suspensionAppeal: 45,
});

/** Writes this side's row in every tenant table two-tenant-fixture.ts does not already fill, parents first. */
export async function seedTenantTableRows(tx: Prisma.TransactionClient, side: FixtureTenantSide): Promise<void> {
	// `DataChangeLog` is written only by the capture triggers, which stamp the session's tenant on each change.
	// Bound to this side's tenant (transaction-local, as on a tenant route), these inserts leave its change-log rows.
	await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${side.tenantId}, true)`;
	const permission = await tx.permission.findFirstOrThrow({ where: { isDeleted: false }, orderBy: { id: "asc" }, select: { id: true } });
	await tx.storedFile.createMany({ data: storedFiles(side), skipDuplicates: true });
	await tx.tenantAsset.createMany({ data: [tenantAsset(side)], skipDuplicates: true });
	await tx.tenantKybFile.createMany({ data: [tenantKybFile(side)], skipDuplicates: true });
	await tx.rewardImage.createMany({ data: [rewardImage(side)], skipDuplicates: true });
	await tx.rewardLocationScope.createMany({ data: [rewardLocationScope(side)], skipDuplicates: true });
	await tx.rewardAudienceMember.createMany({ data: [rewardAudienceMember(side)], skipDuplicates: true });
	await tx.rewardAuditLog.createMany({ data: [rewardAuditLog(side)], skipDuplicates: true });
	await tx.tenantApiKey.createMany({ data: [tenantApiKey(side)], skipDuplicates: true });
	await tx.tenantTerminal.createMany({ data: [tenantTerminal(side)], skipDuplicates: true });
	await tx.tenantInvitation.createMany({ data: [tenantInvitation(side)], skipDuplicates: true });
	await tx.tenantInvitationLocationScope.createMany({ data: [tenantInvitationLocationScope(side)], skipDuplicates: true });
	await tx.broadcast.createMany({ data: [broadcast(side)], skipDuplicates: true });
	await tx.broadcastReport.createMany({ data: [broadcastReport(side)], skipDuplicates: true });
	await tx.tenantBroadcastStrike.createMany({ data: [tenantBroadcastStrike(side)], skipDuplicates: true });
	await tx.notification.createMany({ data: [notification(side)], skipDuplicates: true });
	await tx.notificationDelivery.createMany({ data: [notificationDelivery(side)], skipDuplicates: true });
	await tx.inAppNotification.createMany({ data: [inAppNotification(side)], skipDuplicates: true });
	await tx.paymentIntent.createMany({ data: [paymentIntent(side)], skipDuplicates: true });
	await tx.paymentEvent.createMany({ data: [paymentEvent(side)], skipDuplicates: true });
	await tx.webhookEndpoint.createMany({ data: [webhookEndpoint(side)], skipDuplicates: true });
	await tx.webhookEvent.createMany({ data: [webhookEvent(side)], skipDuplicates: true });
	await tx.webhookDelivery.createMany({ data: [webhookDelivery(side)], skipDuplicates: true });
	await tx.auditLog.createMany({ data: [auditLog(side)], skipDuplicates: true });
	await tx.tenantAuditLog.createMany({ data: [tenantAuditLog(side)], skipDuplicates: true });
	await tx.authorizationAudit.createMany({ data: [authorizationAudit(side)], skipDuplicates: true });
	await tx.auditLegalHold.createMany({ data: [auditLegalHold(side)], skipDuplicates: true });
	await tx.featureFlagOverride.createMany({ data: [featureFlagOverride(side)], skipDuplicates: true });
	await tx.marketingConsent.createMany({ data: [marketingConsent(side)], skipDuplicates: true });
	await tx.resourceAcl.createMany({ data: [resourceAcl(side)], skipDuplicates: true });
	await tx.userPermission.createMany({ data: [userPermission(side, permission.id)], skipDuplicates: true });
	await tx.supportAccessGrant.createMany({ data: [supportAccessGrant(side)], skipDuplicates: true });
	await tx.tenantAccessRequest.createMany({ data: [tenantAccessRequest(side)], skipDuplicates: true });
	await tx.tenantCustomer.createMany({ data: [tenantCustomer(side)], skipDuplicates: true });
	await tx.tenantCustomerBan.createMany({ data: [tenantCustomerBan(side)], skipDuplicates: true });
	await tx.tenantEncryptionKey.createMany({ data: [tenantEncryptionKey(side)], skipDuplicates: true });
	await tx.tenantLifecycleEvent.createMany({ data: [tenantLifecycleEvent(side)], skipDuplicates: true });
	await tx.tenantMerchantProfile.createMany({ data: [tenantMerchantProfile(side)], skipDuplicates: true });
	await tx.tenantPlacement.createMany({ data: [tenantPlacement(side)], skipDuplicates: true });
	await tx.tenantRateLimitOverride.createMany({ data: [tenantRateLimitOverride(side)], skipDuplicates: true });
	await tx.tenantSlugHistory.createMany({ data: [tenantSlugHistory(side)], skipDuplicates: true });
	await tx.tenantSuspensionAppeal.createMany({ data: [tenantSuspensionAppeal(side)], skipDuplicates: true });
}

function storedFile(
	side: FixtureTenantSide,
	sequence: number,
	category: Prisma.StoredFileCreateManyInput["category"],
	visibility: Prisma.StoredFileCreateManyInput["visibility"],
	name: string,
): Prisma.StoredFileCreateManyInput {
	const id = sideId(side, sequence);
	return {
		...BASE,
		id,
		category,
		visibility,
		originalName: name,
		mimeType: "image/png",
		sizeBytes: 1024,
		expectedChecksum: `fixture-${side.label}-${name}`,
		actualChecksum: `fixture-${side.label}-${name}`,
		storageProvider: "local",
		storageContainer: "fixture",
		objectRevision: "1",
		storageBucket: "fixture",
		storagePath: `fixture/${side.label}/${id}.png`,
		publicPath: visibility === "PUBLIC" ? `/files/fixture/${side.label}/${id}.png` : null,
		objectGeneration: "1",
		imageWidth: 64,
		imageHeight: 64,
		status: "READY",
		scanStatus: "CLEAN",
		scannedAt: EPOCH,
		scanResult: "clean",
		uploadedById: side.ownerUserId,
		tenantId: side.tenantId,
		// A product image's catalogue link: these files are a tenant's logo, KYB document and reward image.
		productId: null,
	};
}

function storedFiles(side: FixtureTenantSide): Prisma.StoredFileCreateManyInput[] {
	return [
		storedFile(side, ROW.storedFileLogo, "STORE_LOGO", "PUBLIC", "logo.png"),
		storedFile(side, ROW.storedFileKyb, "MERCHANT_KYB", "PRIVATE", "registration.png"),
		storedFile(side, ROW.storedFileReward, "REWARD_IMAGE", "PUBLIC", "reward.png"),
	];
}

function tenantAsset(side: FixtureTenantSide): Prisma.TenantAssetCreateManyInput {
	return { ...BASE, id: sideId(side, ROW.tenantAsset), tenantId: side.tenantId, assetType: "LOGO", fileId: sideId(side, ROW.storedFileLogo) };
}

function tenantKybFile(side: FixtureTenantSide): Prisma.TenantKybFileCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.tenantKybFile),
		tenantId: side.tenantId,
		fileId: sideId(side, ROW.storedFileKyb),
		submissionId: sideId(side, ROW.kybSubmission),
		isActive: true,
	};
}

function rewardImage(side: FixtureTenantSide): Prisma.RewardImageCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.rewardImage),
		tenantId: side.tenantId,
		rewardId: side.draftRewardId,
		fileId: sideId(side, ROW.storedFileReward),
		position: 0,
	};
}

function rewardLocationScope(side: FixtureTenantSide): Prisma.RewardLocationScopeCreateManyInput {
	return { ...BASE, id: sideId(side, ROW.rewardLocationScope), tenantId: side.tenantId, rewardId: side.draftRewardId, locationId: side.locationId };
}

function rewardAudienceMember(side: FixtureTenantSide): Prisma.RewardAudienceMemberCreateManyInput {
	return { ...BASE, id: sideId(side, ROW.rewardAudienceMember), tenantId: side.tenantId, rewardId: side.draftRewardId, userId: side.customerUserId };
}

function rewardAuditLog(side: FixtureTenantSide): Prisma.RewardAuditLogCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.rewardAuditLog),
		actorUserId: side.ownerUserId,
		tenantId: side.tenantId,
		action: "reward.created",
		metadata: { rewardId: side.draftRewardId },
	};
}

function tenantApiKey(side: FixtureTenantSide): Prisma.TenantApiKeyCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.tenantApiKey),
		tenantId: side.tenantId,
		locationId: side.locationId,
		name: `${side.label} integration key`,
		keyHash: `fixture-${side.label}-integration-key-hash`,
		keyPrefix: `fixture-${side.label}-int`,
		scope: "INTEGRATION",
		createdByUserId: side.ownerUserId,
		revokedAt: null,
		lastUsedAt: EPOCH,
		codeFailureCount: 0,
		codeFailureWindowStartedAt: null,
		codeLockedUntil: null,
	};
}

function tenantTerminal(side: FixtureTenantSide): Prisma.TenantTerminalCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.tenantTerminal),
		tenantId: side.tenantId,
		locationId: side.locationId,
		terminalId: `FIXTURE-${side.label.toUpperCase()}-SPARE`,
		label: `${side.label} spare till`,
		createdByUserId: side.ownerUserId,
		pairingCodeIssuedByUserId: side.ownerUserId,
		pairingCodeIssuedAt: EPOCH,
		apiKeyId: null,
		pairingCodeHash: `fixture-${side.label}-pairing-code-hash`,
		pairingCodeExpiresAt: EPOCH + DAY_MS,
		pairedAt: null,
		lastSeenAt: null,
	};
}

function tenantInvitation(side: FixtureTenantSide): Prisma.TenantInvitationCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.invitation),
		tenantId: side.tenantId,
		email: `fixture-${side.label}-invitee@example.com`,
		tokenHash: `fixture-${side.label}-invitation-token-hash`,
		kind: "TEAM_MEMBER",
		intendedRole: "CASHIER",
		locationScopeType: "SELECTED",
		status: "EXPIRED",
		createdByAdminId: side.ownerUserId,
		acceptedByUserId: null,
		expiresAt: EPOCH + DAY_MS,
		acceptedAt: null,
		documentsSubmittedAt: null,
	};
}

function tenantInvitationLocationScope(side: FixtureTenantSide): Prisma.TenantInvitationLocationScopeCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.invitationScope),
		tenantId: side.tenantId,
		invitationId: sideId(side, ROW.invitation),
		locationId: side.locationId,
	};
}

function broadcast(side: FixtureTenantSide): Prisma.BroadcastCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.broadcast),
		tenantId: side.tenantId,
		authorUserId: side.ownerUserId,
		approverUserId: side.platformUserId,
		status: "SENT",
		category: "MARKETING",
		title: `${side.label} fixture broadcast`,
		body: { text: "Fixture broadcast" },
		audienceFilter: { tenantCustomers: true },
		channels: ["IN_APP"],
		sendMode: "INSTANT",
		sendAt: EPOCH,
		localSendAt: EPOCH,
		startsAt: EPOCH,
		sendingWeek: "2023-W46",
		audienceCount: 1,
		sendingStartedAt: EPOCH,
		completedAt: EPOCH,
		cancelledAt: null,
		pausedAt: null,
		pauseReason: null,
		approvedAt: EPOCH,
	};
}

function broadcastReport(side: FixtureTenantSide): Prisma.BroadcastReportCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.broadcastReport),
		broadcastId: sideId(side, ROW.broadcast),
		tenantId: side.tenantId,
		reporterUserId: side.customerUserId,
		reason: "SPAM",
		note: "Fixture report",
		status: "UPHELD",
		reviewedBy: side.platformUserId,
		reviewedAt: EPOCH,
	};
}

function tenantBroadcastStrike(side: FixtureTenantSide): Prisma.TenantBroadcastStrikeCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.broadcastStrike),
		tenantId: side.tenantId,
		broadcastId: sideId(side, ROW.broadcast),
		issuedBy: side.platformUserId,
		issuedAt: EPOCH,
	};
}

function notification(side: FixtureTenantSide): Prisma.NotificationCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.notification),
		recipientUserId: side.customerUserId,
		recipientKey: `user:${side.customerUserId}`,
		contactAddress: "fixture-customer-c@example.com",
		tenantId: side.tenantId,
		typeKey: "broadcast.marketing",
		category: "MARKETING",
		dedupeKey: `fixture-${side.label}-broadcast`,
		payload: { broadcastId: sideId(side, ROW.broadcast) },
		locale: "en",
		broadcastId: sideId(side, ROW.broadcast),
		groupKey: `fixture-${side.label}`,
		fannedOutAt: EPOCH,
		notBefore: EPOCH,
		attachment: { kind: "none" },
	};
}

function notificationDelivery(side: FixtureTenantSide): Prisma.NotificationDeliveryCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.notificationDelivery),
		notificationId: sideId(side, ROW.notification),
		recipientUserId: side.customerUserId,
		tenantId: side.tenantId,
		typeKey: "broadcast.marketing",
		channel: "IN_APP",
		status: "DELIVERED",
		reason: null,
		heldUntil: null,
		attempts: 1,
		maskedDestination: "f***@example.com",
		pushDeviceId: null,
		providerMessageId: `fixture-${side.label}-message`,
		lastError: null,
		sentAt: EPOCH,
		deliveredAt: EPOCH,
		openedAt: EPOCH,
		fallbackDeliveryId: null,
	};
}

function inAppNotification(side: FixtureTenantSide): Prisma.InAppNotificationCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.inAppNotification),
		notificationId: sideId(side, ROW.notification),
		userId: side.customerUserId,
		tenantId: side.tenantId,
		surface: "CUSTOMER",
		typeKey: "broadcast.marketing",
		category: "MARKETING",
		title: `${side.label} fixture broadcast`,
		body: "Fixture broadcast",
		richBody: { text: "Fixture broadcast" },
		link: "/rewards",
		icon: "megaphone",
		senderName: `Tenant ${side.label.toUpperCase()}`,
		senderLogoUrl: `/files/fixture/${side.label}/logo.png`,
		attachment: { kind: "none" },
		groupKey: `fixture-${side.label}`,
		groupCount: 1,
		broadcastId: sideId(side, ROW.broadcast),
		readAt: EPOCH,
		archivedAt: null,
	};
}

function paymentIntent(side: FixtureTenantSide): Prisma.PaymentIntentCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.paymentIntent),
		tenantId: side.tenantId,
		provider: "FAKE",
		status: "PAID",
		amountMinor: 1000,
		currency: "MYR",
		description: `${side.label} fixture payment`,
		payerName: "Customer C",
		payerEmail: "fixture-customer-c@example.com",
		idempotencyKey: `fixture-${side.label}-payment`,
		providerPaymentId: `fixture-${side.label}-provider-payment`,
		checkoutUrl: `https://payments.example.com/fixture-${side.label}`,
		paidAt: EPOCH,
	};
}

function paymentEvent(side: FixtureTenantSide): Prisma.PaymentEventCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.paymentEvent),
		tenantId: side.tenantId,
		paymentIntentId: sideId(side, ROW.paymentIntent),
		source: "CALLBACK",
		providerStatus: "paid",
		status: "PAID",
		effect: "APPLIED",
		amountMinor: 1000,
		occurredAt: EPOCH,
	};
}

function webhookEndpoint(side: FixtureTenantSide): Prisma.WebhookEndpointCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.webhookEndpoint),
		tenantId: side.tenantId,
		url: `https://hooks.example.com/fixture-${side.label}`,
		description: `${side.label} fixture endpoint`,
		eventTypes: ["reward.redeemed"],
		status: "ACTIVE",
		disabledReason: null,
		disabledAt: null,
		secretCiphertext: `fixture-${side.label}-secret-ciphertext`,
		secretHint: "abcd",
		previousSecretCiphertext: null,
		previousSecretExpiresAt: null,
		consecutiveFailures: 0,
		lastDeliveryAt: EPOCH,
		createdByUserId: side.ownerUserId,
		version: 1,
	};
}

function webhookEvent(side: FixtureTenantSide): Prisma.WebhookEventCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.webhookEvent),
		tenantId: side.tenantId,
		eventType: "reward.redeemed",
		apiVersion: "2026-01-01",
		payload: { redemptionId: side.redemptionId },
		occurredAt: EPOCH,
		fannedOutAt: EPOCH,
	};
}

function webhookDelivery(side: FixtureTenantSide): Prisma.WebhookDeliveryCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.webhookDelivery),
		tenantId: side.tenantId,
		endpointId: sideId(side, ROW.webhookEndpoint),
		eventId: sideId(side, ROW.webhookEvent),
		eventType: "reward.redeemed",
		status: "SUCCEEDED",
		attempts: 1,
		nextAttemptAt: null,
		lastAttemptAt: EPOCH,
		lastStatusCode: 200,
		lastError: null,
		lastDurationMs: 25,
		deliveredAt: EPOCH,
	};
}

function auditLog(side: FixtureTenantSide): Prisma.AuditLogCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.auditLog),
		correlationId: `fixture-${side.label}-request`,
		traceId: `fixture-${side.label}-trace`,
		occurredAt: EPOCH,
		completedAt: EPOCH,
		method: "PATCH",
		endpoint: "/v1/merchant/rewards/:id",
		path: `/v1/merchant/rewards/${side.draftRewardId}`,
		outcome: "SUCCEEDED",
		responseStatus: 200,
		errorCode: null,
		actorUserId: side.ownerUserId,
		impersonatorUserId: null,
		impersonationSessionId: null,
		supportAccessGrantId: null,
		sessionId: `fixture-${side.label}-session`,
		authMethod: "BEARER_TOKEN",
		apiKeyId: null,
		terminalId: null,
		tenantId: side.tenantId,
		locationId: side.locationId,
		claimedTenantId: side.tenantId,
		claimedLocationId: side.locationId,
		ipAddress: "203.0.113.10",
		userAgent: "fixture-agent",
		browserName: "Firefox",
		browserVersion: "140",
		osName: "macOS",
		osVersion: "26",
		deviceType: "DESKTOP",
		deviceModel: "Mac",
		ipVersion: 4,
		ipScope: "DOCUMENTATION",
		geoCountry: "MY",
		geoRegion: "Kuala Lumpur",
		geoCity: "Kuala Lumpur",
		geoTimeZone: "Asia/Kuala_Lumpur",
		clientType: "merchant",
		httpVersion: "2",
		host: "api.example.com",
		origin: "https://merchant.example.com",
		referer: "https://merchant.example.com/rewards",
		acceptLanguage: "en",
		requestContentType: "application/json",
		requestBytes: 2,
		idempotencyKey: `fixture-${side.label}-idempotency`,
		requestHeaders: { accept: "application/json" },
		requestParams: { id: side.draftRewardId },
		requestBody: { title: "Fixture" },
		responseBody: { id: side.draftRewardId },
		errorDetail: { none: true },
		systemOperations: [],
	};
}

function tenantAuditLog(side: FixtureTenantSide): Prisma.TenantAuditLogCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.tenantAuditLog),
		tenantId: side.tenantId,
		actorUserId: side.ownerUserId,
		action: "reward.updated",
		resourceType: "REWARD",
		resourceId: side.draftRewardId,
		decision: "ALLOW",
		correlationId: `fixture-${side.label}-request`,
		metadata: { field: "title" },
	};
}

function authorizationAudit(side: FixtureTenantSide): Prisma.AuthorizationAuditCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.authorizationAudit),
		actorId: side.ownerUserId,
		tenantId: side.tenantId,
		locationId: side.locationId,
		action: "UPDATE",
		resource: "REWARD",
		resourceId: side.draftRewardId,
		decision: "ALLOW",
		reason: "role permission",
		policyIds: ["rbac"],
		aclIds: [],
		evaluation: { path: "role" },
		ipAddress: "203.0.113.10",
		userAgent: "fixture-agent",
		requestId: `fixture-${side.label}-request`,
		durationMs: 1,
	};
}

function auditLegalHold(side: FixtureTenantSide): Prisma.AuditLegalHoldCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.legalHold),
		tenantId: side.tenantId,
		userId: side.ownerUserId,
		reason: "Fixture legal hold",
		placedByUserId: side.platformUserId,
		placedAt: EPOCH,
		liftedAt: null,
		liftedByUserId: null,
	};
}

function featureFlagOverride(side: FixtureTenantSide): Prisma.FeatureFlagOverrideCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.featureFlagOverride),
		key: `fixture.${side.label}.flag`,
		unit: "TENANT",
		userId: null,
		locationId: null,
		tenantId: side.tenantId,
		isOn: true,
		reason: "Fixture override",
	};
}

function marketingConsent(side: FixtureTenantSide): Prisma.MarketingConsentCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.marketingConsent),
		userId: side.customerUserId,
		scope: "TENANT",
		tenantId: side.tenantId,
		granted: true,
		source: "FIRST_CLAIM",
		wordingVersion: "fixture-1",
		ip: "203.0.113.10",
		userAgent: "fixture-agent",
		occurredAt: EPOCH,
	};
}

function resourceAcl(side: FixtureTenantSide): Prisma.ResourceAclCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.resourceAcl),
		subjectType: "MEMBERSHIP",
		subjectId: side.ownerMembershipId,
		action: "VIEW",
		resourceType: "REWARD",
		resourceId: side.draftRewardId,
		effect: "ALLOW",
		scope: "RESOURCE",
		tenantId: side.tenantId,
		locationId: side.locationId,
		expiresAt: FAR_FUTURE,
		assignedBy: side.ownerUserId,
		reason: "Fixture share",
		membershipId: side.ownerMembershipId,
		level: "VIEW",
	};
}

function userPermission(side: FixtureTenantSide, permissionId: string): Prisma.UserPermissionCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.userPermission),
		userId: side.ownerUserId,
		permissionId,
		effect: "ALLOW",
		assignedAt: EPOCH,
		assignedBy: side.platformUserId,
		expiresAt: FAR_FUTURE,
		tenantId: side.tenantId,
		// Tenant-wide: a store-level grant would add a store key the owner's all-stores membership does not have.
		locationId: null,
		grantedVia: "fixture",
	};
}

function supportAccessGrant(side: FixtureTenantSide): Prisma.SupportAccessGrantCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.supportAccessGrant),
		tenantId: side.tenantId,
		supportUserId: side.platformUserId,
		mode: "READ_ONLY",
		status: "EXPIRED",
		reason: "Fixture support ticket",
		ticketRef: `FIXTURE-${side.label.toUpperCase()}`,
		tenantApprovedById: side.ownerUserId,
		expiresAt: EPOCH + DAY_MS,
		revokedAt: null,
	};
}

function tenantAccessRequest(side: FixtureTenantSide): Prisma.TenantAccessRequestCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.accessRequest),
		tenantId: side.tenantId,
		userId: side.customerUserId,
		status: "REJECTED",
		message: "Fixture request to join",
		reviewedById: side.ownerUserId,
		reviewedAt: EPOCH,
	};
}

function tenantCustomer(side: FixtureTenantSide): Prisma.TenantCustomerCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.tenantCustomer),
		tenantId: side.tenantId,
		userId: side.customerUserId,
		firstClaimedAt: EPOCH,
		lastClaimedAt: EPOCH,
		claimCount: 1,
		lastRedeemedAt: EPOCH,
		leftAt: null,
	};
}

function tenantCustomerBan(side: FixtureTenantSide): Prisma.TenantCustomerBanCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.customerBan),
		tenantId: side.tenantId,
		customerUserId: side.customerUserId,
		sourceRedemptionId: side.redemptionId,
		reason: "Fixture ban, lifted",
		bannedByUserId: side.ownerUserId,
		bannedAt: EPOCH,
		liftedByUserId: side.ownerUserId,
		liftedAt: EPOCH + DAY_MS,
	};
}

function tenantEncryptionKey(side: FixtureTenantSide): Prisma.TenantEncryptionKeyCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.encryptionKey),
		tenantId: side.tenantId,
		// Version 0 and REVOKED: a real tenant key (version 1, ACTIVE) is created on first use and must not collide.
		keyVersion: 0,
		wrappedKey: `fixture-${side.label}-wrapped-key`,
		kmsKeyId: "fixture-kms-key",
		status: "REVOKED",
		// Never re-wrapped: a re-wrapped key carries its `encryption.tenant_key.rewrapped` audit row, which this one has not.
		rotatedAt: null,
	};
}

function tenantLifecycleEvent(side: FixtureTenantSide): Prisma.TenantLifecycleEventCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.lifecycleEvent),
		tenantId: side.tenantId,
		fromState: "PROVISIONING",
		toState: "ACTIVE",
		actorUserId: side.platformUserId,
		reason: "Fixture activation",
		correlationId: `fixture-${side.label}-activation`,
	};
}

function tenantMerchantProfile(side: FixtureTenantSide): Prisma.TenantMerchantProfileCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.merchantProfile),
		tenantId: side.tenantId,
		legalName: `Tenant ${side.label.toUpperCase()} Sdn Bhd`,
		category: "food",
		addressText: "1 Fixture Street",
		city: "KUALA_LUMPUR",
		kybStatus: "APPROVED",
		kybFields: { registrationNumber: `FIXTURE-${side.label.toUpperCase()}` },
		contactEmail: `fixture-${side.label}-owner@example.com`,
		contactPhone: "+60123456789",
		requireRegisteredTerminals: false,
	};
}

function tenantPlacement(side: FixtureTenantSide): Prisma.TenantPlacementCreateManyInput {
	return { ...BASE, id: sideId(side, ROW.placement), tenantId: side.tenantId, kind: "SHARED", regionCode: "default" };
}

function tenantRateLimitOverride(side: FixtureTenantSide): Prisma.TenantRateLimitOverrideCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.rateLimitOverride),
		tenantId: side.tenantId,
		policyName: `fixture-${side.label}-policy`,
		limit: 100,
		windowMs: 60_000n,
		reason: "Fixture override",
		expiresAt: FAR_FUTURE,
		setByUserId: side.platformUserId,
	};
}

function tenantSlugHistory(side: FixtureTenantSide): Prisma.TenantSlugHistoryCreateManyInput {
	return { ...BASE, id: sideId(side, ROW.slugHistory), tenantId: side.tenantId, slug: `fixture-tenant-${side.label}-old`, reservedUntil: FAR_FUTURE };
}

function tenantSuspensionAppeal(side: FixtureTenantSide): Prisma.TenantSuspensionAppealCreateManyInput {
	return {
		...BASE,
		id: sideId(side, ROW.suspensionAppeal),
		tenantId: side.tenantId,
		submittedByUserId: side.ownerUserId,
		message: "Fixture appeal",
		status: "REJECTED",
		reviewedByUserId: side.platformUserId,
		reviewedAt: EPOCH,
		reviewNote: "Fixture review",
	};
}
