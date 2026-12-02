import type { NotificationAttachment } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RECORD_RETENTION_MS } from "../../../../../platform/domain/record-retention";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { ADMIN_PANEL_ROLE_NAMES } from "../../../../authorization/public-api";
import type { NewDelivery, NewInAppNotification } from "../../../application/ports/notification-store.port";
import { PrismaNotificationStore } from "../prisma-notification.store";

const NOW = 1_800_000_000_000;
const USER = "11111111-1111-4111-8111-111111111111";
const TENANT = "33333333-3333-4333-8333-333333333333";
const NOTIFICATION = "55555555-5555-4555-8555-555555555555";
const DELIVERY = "66666666-6666-4666-8666-666666666666";
const DEVICE = "77777777-7777-4777-8777-777777777777";
const BROADCAST = "88888888-8888-4888-8888-888888888888";
const IMAGE = "99999999-9999-4999-8999-999999999999";
const ATTACHMENT: NotificationAttachment = { name: "menu.png", mimeType: "image/png", sizeBytes: 10, width: 4, height: 3, path: "/files/menu.png", previewPath: null };

function notificationRow(overrides: object = {}): object {
	return {
		id: NOTIFICATION,
		recipientUserId: USER,
		contactAddress: null,
		tenantId: TENANT,
		typeKey: "reward.claimed",
		category: "TRANSACTIONAL",
		payload: { rewardId: "r-1" },
		locale: "en",
		broadcastId: null,
		fannedOutAt: null,
		notBefore: null,
		createdAt: BigInt(NOW),
		attachment: null,
		...overrides,
	};
}

function deliveryInput(overrides: Partial<NewDelivery> = {}): NewDelivery {
	return {
		id: DELIVERY,
		notificationId: NOTIFICATION,
		recipientUserId: USER,
		tenantId: TENANT,
		typeKey: "reward.claimed",
		channel: "PUSH",
		status: "QUEUED",
		reason: null,
		heldUntil: null,
		maskedDestination: null,
		pushDeviceId: DEVICE,
		providerMessageId: null,
		...overrides,
	};
}

function inAppInput(overrides: Partial<NewInAppNotification> = {}): NewInAppNotification {
	return {
		id: "in-app-1",
		notificationId: NOTIFICATION,
		userId: USER,
		tenantId: TENANT,
		surface: "CUSTOMER",
		typeKey: "reward.claimed",
		category: "TRANSACTIONAL",
		rendering: { title: "Claimed", body: "You claimed it", link: null, icon: null },
		richBody: null,
		senderName: null,
		senderLogoUrl: null,
		attachment: null,
		groupKey: null,
		broadcastId: null,
		...overrides,
	};
}

describe("PrismaNotificationStore", () => {
	const prisma = new RecordingPrisma();
	const sources = vi.fn<(fileIds: readonly string[]) => Promise<ReadonlyMap<string, string>>>();
	const resolve = vi.fn<(stored: string | null) => string | null>();
	const store = new PrismaNotificationStore(prisma.client, "RewardHub", { sources }, resolve);

	beforeEach(() => {
		prisma.reset();
		sources.mockReset().mockResolvedValue(new Map([[IMAGE, "https://cdn.example.com/menu.png"]]));
		resolve.mockReset().mockImplementation((stored: string | null): string | null => (stored === null ? null : `https://api.example.com${stored}`));
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("notifications", () => {
		it("reads a notification with its attachment's public links", async () => {
			prisma.answer("notification.findFirst", notificationRow({ fannedOutAt: BigInt(NOW), notBefore: BigInt(NOW - 1), attachment: ATTACHMENT }));

			const found = await store.findNotification(NOTIFICATION);

			expect(found).toMatchObject({
				id: NOTIFICATION,
				category: "TRANSACTIONAL",
				payload: { rewardId: "r-1" },
				fannedOutAt: NOW,
				notBefore: NOW - 1,
				createdAt: NOW,
				attachment: { stored: ATTACHMENT, links: { url: "https://api.example.com/files/menu.png", previewUrl: null } },
			});
			expect(prisma.argsOf("notification.findFirst")).toEqual([{ where: { id: NOTIFICATION, isDeleted: false } }]);
		});

		it("drops an attachment it cannot link, or none at all", async () => {
			resolve.mockReturnValue(null);
			prisma.answer("notification.findFirst", notificationRow({ attachment: ATTACHMENT }), notificationRow(), null);

			await expect(store.findNotification(NOTIFICATION)).resolves.toMatchObject({ attachment: null, fannedOutAt: null, notBefore: null });
			await expect(store.findNotification(NOTIFICATION)).resolves.toMatchObject({ attachment: null });
			await expect(store.findNotification(NOTIFICATION)).resolves.toBeNull();
		});

		it("claims a due notification for fan-out exactly once", async () => {
			prisma.answer("$executeRaw", 1, 0);

			await expect(store.claimForFanOut(NOTIFICATION, NOW)).resolves.toBe(true);
			await expect(store.claimForFanOut(NOTIFICATION, NOW)).resolves.toBe(false);
			const [sql = ""] = prisma.sqlOf("$executeRaw");
			expect(sql).toContain('SET "fannedOutAt" = ?');
			expect(sql).toContain("b.status = 'PAUSED'");
		});

		it("lists the unfanned notifications older than a time", async () => {
			prisma.answer("$queryRaw", [{ id: NOTIFICATION }]);

			await expect(store.unfannedNotifications(NOW - 1, NOW, 5)).resolves.toEqual([NOTIFICATION]);
			expect(prisma.firstCall("$queryRaw").slice(1)).toEqual([BigInt(NOW - 1), BigInt(NOW), 5]);
		});
	});

	describe("recipients", () => {
		const user = {
			id: USER,
			fullName: "Ann",
			email: "ann@example.com",
			emailVerifiedAt: BigInt(NOW),
			phone: null,
			phoneVerifiedAt: null,
			locale: "en",
			isDeleted: false,
			isActive: true,
			isSuperAdmin: false,
		};

		it("profiles a customer who is also a merchant and an admin", async () => {
			prisma
				.answer("user.findUnique", user)
				.answer("membership.findMany", [{ tenantId: TENANT }])
				.answer("userRole.count", 1);

			const profile = await store.recipientProfile(USER);

			expect(profile).toEqual({
				userId: USER,
				fullName: "Ann",
				email: "ann@example.com",
				emailVerified: true,
				phone: null,
				phoneVerified: false,
				locale: "en",
				isDeleted: false,
				isActive: true,
				surfaces: ["CUSTOMER", "MERCHANT", "ADMIN"],
				memberTenantIds: [TENANT],
			});
			expect(prisma.argsOf("userRole.count")).toEqual([
				{ where: { userId: USER, isDeleted: false, role: { name: { in: [...ADMIN_PANEL_ROLE_NAMES] }, tenantId: null, isDeleted: false } } },
			]);
		});

		it("profiles a plain customer, and a super admin without an admin role", async () => {
			prisma.answer("user.findUnique", { ...user, emailVerifiedAt: null, phone: "+6590000000", phoneVerifiedAt: BigInt(NOW) }, { ...user, isSuperAdmin: true });

			await expect(store.recipientProfile(USER)).resolves.toMatchObject({ surfaces: ["CUSTOMER"], emailVerified: false, phoneVerified: true, memberTenantIds: [] });
			await expect(store.recipientProfile(USER)).resolves.toMatchObject({ surfaces: ["CUSTOMER", "ADMIN"] });
		});

		it("has no profile for an unknown user", async () => {
			await expect(store.recipientProfile(USER)).resolves.toBeNull();
			expect(prisma.operations()).toEqual(["user.findUnique"]);
		});

		it("reads a tenant's standing", async () => {
			prisma.answer(
				"tenant.findFirst",
				{ lifecycleState: "ACTIVE", displayName: "Kopi", broadcastsDisabledAt: null },
				{ lifecycleState: "SUSPENDED", displayName: "Kopi", broadcastsDisabledAt: BigInt(NOW) },
				null,
			);

			await expect(store.tenantStanding(TENANT)).resolves.toEqual({ lifecycleState: "ACTIVE", displayName: "Kopi", logoUrl: null, broadcastsDisabledAt: null });
			await expect(store.tenantStanding(TENANT)).resolves.toMatchObject({ lifecycleState: "SUSPENDED", broadcastsDisabledAt: NOW });
			await expect(store.tenantStanding(TENANT)).resolves.toBeNull();
		});

		it("reads preferences and the schedule", async () => {
			prisma
				.answer("notificationPreference.findMany", [{ tenantKey: "*", category: "MARKETING", channel: "EMAIL", enabled: false }])
				.answer(
					"notificationSchedule.findFirst",
					{ quietHoursEnabled: true, quietStartMinute: 1320, quietEndMinute: 420, timeZone: "Asia/Singapore", digestFrequency: "WEEKLY" },
					null,
				);

			await expect(store.preferences(USER)).resolves.toEqual([{ tenantKey: "*", category: "MARKETING", channel: "EMAIL", enabled: false }]);
			await expect(store.schedule(USER)).resolves.toEqual({
				quietHoursEnabled: true,
				quietStartMinute: 1320,
				quietEndMinute: 420,
				timeZone: "Asia/Singapore",
				digestFrequency: "WEEKLY",
			});
			await expect(store.schedule(USER)).resolves.toBeNull();
		});

		it("reads the latest marketing consent of the platform or a tenant", async () => {
			prisma.answer("marketingConsent.findFirst", { granted: true }, null);

			await expect(store.hasMarketingConsent(USER, null)).resolves.toBe(true);
			await expect(store.hasMarketingConsent(USER, TENANT)).resolves.toBe(false);
			expect(prisma.argsOf("marketingConsent.findFirst")).toEqual([
				{ where: { userId: USER, scope: "PLATFORM", tenantId: null, isDeleted: false }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { granted: true } },
				{ where: { userId: USER, scope: "TENANT", tenantId: TENANT, isDeleted: false }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], select: { granted: true } },
			]);
		});

		it("knows a customer who left, was banned, or still belongs", async () => {
			prisma.answer("tenantCustomer.findFirst", { leftAt: BigInt(NOW) }, { leftAt: null }, null).answer("tenantCustomerBan.count", 1, 0);

			await expect(store.hasLeftTenant(USER, TENANT)).resolves.toBe(true);
			await expect(store.hasLeftTenant(USER, TENANT)).resolves.toBe(true);
			await expect(store.hasLeftTenant(USER, TENANT)).resolves.toBe(false);
			expect(prisma.argsOf("tenantCustomerBan.count")).toHaveLength(2);
		});

		it("knows a suppressed destination", async () => {
			prisma.answer("notificationSuppression.count", 1, 0);

			await expect(store.isSuppressed("EMAIL", "hash")).resolves.toBe(true);
			await expect(store.isSuppressed("EMAIL", "hash")).resolves.toBe(false);
		});
	});

	describe("push devices", () => {
		const device = {
			id: DEVICE,
			userId: USER,
			platform: "IOS",
			surface: "CUSTOMER",
			tokenCiphertext: "token",
			installationIdCiphertext: "install",
			deviceLabel: "iPhone",
			revokedAt: null,
		};

		it("lists a user's active devices, newest first", async () => {
			prisma.answer("pushDevice.findMany", [device]);

			await expect(store.activePushDevices(USER)).resolves.toEqual([
				{ id: DEVICE, platform: "IOS", surface: "CUSTOMER", tokenCiphertext: "token", installationIdCiphertext: "install", deviceLabel: "iPhone" },
			]);
			expect(prisma.argsOf("pushDevice.findMany")).toEqual([{ where: { userId: USER, revokedAt: null, isDeleted: false }, orderBy: { lastSeenAt: "desc" } }]);
		});

		it("finds a device, revoked or not", async () => {
			prisma.answer("pushDevice.findFirst", device, { ...device, revokedAt: BigInt(NOW) }, null);

			await expect(store.findPushDevice(DEVICE)).resolves.toMatchObject({ userId: USER, revokedAt: null });
			await expect(store.findPushDevice(DEVICE)).resolves.toMatchObject({ revokedAt: NOW });
			await expect(store.findPushDevice(DEVICE)).resolves.toBeNull();
		});

		it("revokes a device once", async () => {
			await store.revokePushDevice(DEVICE, "unregistered", NOW);

			expect(prisma.argsOf("pushDevice.updateMany")).toEqual([
				{ where: { id: DEVICE, revokedAt: null }, data: { revokedAt: BigInt(NOW), revokedReason: "unregistered", updatedAt: BigInt(NOW) } },
			]);
		});

		it("revokes the devices whose session ended", async () => {
			prisma
				.answer("pushDevice.findMany", [
					{ id: DEVICE, deviceSessionId: "live" },
					{ id: "ended-device", deviceSessionId: "ended" },
				])
				.answer("refreshToken.findMany", [{ id: "live" }])
				.answer("pushDevice.updateMany", { count: 1 });

			await expect(store.revokeDevicesOfEndedSessions(NOW)).resolves.toBe(1);
			expect(prisma.argsOf("refreshToken.findMany")).toEqual([
				{ where: { id: { in: ["live", "ended"] }, isDeleted: false, expiresAt: { gt: BigInt(NOW) } }, select: { id: true } },
			]);
			expect(prisma.argsOf("pushDevice.updateMany")).toEqual([
				{ where: { id: { in: ["ended-device"] }, revokedAt: null }, data: { revokedAt: BigInt(NOW), revokedReason: "session-ended", updatedAt: BigInt(NOW) } },
			]);
		});

		it("revokes nothing without devices, or when every session is live", async () => {
			await expect(store.revokeDevicesOfEndedSessions(NOW)).resolves.toBe(0);
			prisma.answer("pushDevice.findMany", [{ id: DEVICE, deviceSessionId: "live" }]).answer("refreshToken.findMany", [{ id: "live" }]);

			await expect(store.revokeDevicesOfEndedSessions(NOW)).resolves.toBe(0);
			expect(prisma.operations()).not.toContain("pushDevice.updateMany");
		});
	});

	describe("inbox", () => {
		it("finds and updates a grouped inbox row", async () => {
			prisma.answer("inAppNotification.findMany", [{ id: "in-app-1", surface: "MERCHANT", groupCount: 2 }]);

			await expect(store.findGroupedInApp(USER, "reward.claimed", "group", NOW - 1)).resolves.toEqual([{ id: "in-app-1", surface: "MERCHANT", groupCount: 2 }]);
			await store.updateGroupedInApp("in-app-1", 3, { title: "3 claims", body: "Three", link: "/rewards", icon: "gift" }, NOW);

			expect(prisma.argsOf("inAppNotification.findMany")).toEqual([
				{
					where: { userId: USER, typeKey: "reward.claimed", groupKey: "group", readAt: null, archivedAt: null, isDeleted: false, createdAt: { gte: BigInt(NOW - 1) } },
					select: { id: true, surface: true, groupCount: true },
				},
			]);
			expect(prisma.argsOf("inAppNotification.update")).toEqual([
				{ where: { id: "in-app-1" }, data: { groupCount: 3, title: "3 claims", body: "Three", link: "/rewards", icon: "gift", updatedAt: BigInt(NOW) } },
			]);
		});

		it("inserts inbox rows with their rich body and attachment only when they have one, and nothing for none", async () => {
			await store.insertInApp([]);
			await store.insertInApp([inAppInput(), inAppInput({ id: "in-app-2", richBody: { type: "doc" }, attachment: ATTACHMENT })]);

			expect(prisma.argsOf("inAppNotification.createMany")).toEqual([
				{
					data: [
						{
							id: "in-app-1",
							notificationId: NOTIFICATION,
							userId: USER,
							tenantId: TENANT,
							surface: "CUSTOMER",
							typeKey: "reward.claimed",
							category: "TRANSACTIONAL",
							title: "Claimed",
							body: "You claimed it",
							link: null,
							icon: null,
							senderName: null,
							senderLogoUrl: null,
							groupKey: null,
							broadcastId: null,
						},
						{
							id: "in-app-2",
							notificationId: NOTIFICATION,
							userId: USER,
							tenantId: TENANT,
							surface: "CUSTOMER",
							typeKey: "reward.claimed",
							category: "TRANSACTIONAL",
							title: "Claimed",
							body: "You claimed it",
							link: null,
							icon: null,
							richBody: { type: "doc" },
							senderName: null,
							senderLogoUrl: null,
							attachment: ATTACHMENT,
							groupKey: null,
							broadcastId: null,
						},
					],
				},
			]);
		});

		it("counts the unread inbox of a surface", async () => {
			prisma.answer("inAppNotification.count", 4);

			await expect(store.unreadCount(USER, "CUSTOMER")).resolves.toBe(4);
			expect(prisma.argsOf("inAppNotification.count")).toEqual([{ where: { userId: USER, surface: "CUSTOMER", readAt: null, archivedAt: null, isDeleted: false } }]);
		});
	});

	describe("deliveries", () => {
		it("inserts deliveries, stamping sent and delivered times by status, and nothing for none", async () => {
			vi.useFakeTimers({ now: NOW });

			await store.insertDeliveries([]);
			await store.insertDeliveries([
				deliveryInput({ heldUntil: NOW + 1, status: "HELD", reason: "quiet-hours" }),
				deliveryInput({ id: "sent", status: "SENT" }),
				deliveryInput({ id: "delivered", status: "DELIVERED" }),
			]);

			expect(prisma.argsOf("notificationDelivery.createMany")).toMatchObject([
				{
					data: [
						{ id: DELIVERY, status: "HELD", reason: "quiet-hours", heldUntil: BigInt(NOW + 1) },
						{ id: "sent", status: "SENT", heldUntil: null, sentAt: BigInt(NOW) },
						{ id: "delivered", status: "DELIVERED", sentAt: BigInt(NOW), deliveredAt: BigInt(NOW) },
					],
				},
			]);
		});

		it("reads a delivery with or without a reason", async () => {
			const row = {
				id: DELIVERY,
				notificationId: NOTIFICATION,
				channel: "SMS",
				status: "FAILED",
				reason: "quiet-hours",
				attempts: 2,
				pushDeviceId: null,
				recipientUserId: USER,
				tenantId: null,
				typeKey: "reward.claimed",
			};
			prisma.answer("notificationDelivery.findFirst", row, { ...row, reason: null }, null);

			await expect(store.findDelivery(DELIVERY)).resolves.toEqual(row);
			await expect(store.findDelivery(DELIVERY)).resolves.toMatchObject({ reason: null });
			await expect(store.findDelivery(DELIVERY)).resolves.toBeNull();
		});

		it("moves a delivery between states, counting an attempt on sending and clearing a hold on release", async () => {
			prisma.answer("notificationDelivery.updateMany", { count: 1 }, { count: 0 });

			await expect(store.transitionDelivery(DELIVERY, "QUEUED", "SENDING", NOW)).resolves.toBe(true);
			await expect(store.transitionDelivery(DELIVERY, "HELD", "QUEUED", NOW)).resolves.toBe(false);
			expect(prisma.argsOf("notificationDelivery.updateMany")).toEqual([
				{ where: { id: DELIVERY, status: "QUEUED" }, data: { status: "SENDING", updatedAt: BigInt(NOW), attempts: { increment: 1 } } },
				{ where: { id: DELIVERY, status: "HELD" }, data: { status: "QUEUED", updatedAt: BigInt(NOW), heldUntil: null, reason: null } },
			]);
		});

		it("completes a delivery, stamping the sent time when it was sent or delivered", async () => {
			await store.completeDelivery(DELIVERY, { status: "SENT", reason: null, providerMessageId: "m-1", error: null }, NOW);
			await store.completeDelivery(DELIVERY, { status: "DELIVERED", reason: null, providerMessageId: "m-1", error: null }, NOW);
			await store.completeDelivery(DELIVERY, { status: "FAILED", reason: "provider-error", providerMessageId: null, error: "boom" }, NOW);

			expect(prisma.argsOf("notificationDelivery.update")).toEqual([
				{ where: { id: DELIVERY }, data: { status: "SENT", reason: null, providerMessageId: "m-1", lastError: null, updatedAt: BigInt(NOW), sentAt: BigInt(NOW) } },
				{ where: { id: DELIVERY }, data: { status: "DELIVERED", reason: null, providerMessageId: "m-1", lastError: null, updatedAt: BigInt(NOW), sentAt: BigInt(NOW) } },
				{ where: { id: DELIVERY }, data: { status: "FAILED", reason: "provider-error", providerMessageId: null, lastError: "boom", updatedAt: BigInt(NOW) } },
			]);
		});

		it("scrubs the payload only once no delivery can still need it", async () => {
			prisma.answer("notificationDelivery.count", 1, 0);

			await store.scrubPayloadWhenDone(NOTIFICATION, NOW);
			await store.scrubPayloadWhenDone(NOTIFICATION, NOW);

			expect(prisma.argsOf("notificationDelivery.count")).toEqual([
				{ where: { notificationId: NOTIFICATION, status: { in: ["PENDING", "HELD", "QUEUED", "SENDING"] } } },
				{ where: { notificationId: NOTIFICATION, status: { in: ["PENDING", "HELD", "QUEUED", "SENDING"] } } },
			]);
			expect(prisma.argsOf("notification.update")).toEqual([{ where: { id: NOTIFICATION }, data: { payload: {}, updatedAt: BigInt(NOW) } }]);
		});

		it("lists the held and stuck push and SMS deliveries due again", async () => {
			prisma.answer("notificationDelivery.findMany", [{ id: DELIVERY, channel: "PUSH", status: "HELD" }]);

			await expect(store.dueDeliveries(NOW, 10)).resolves.toEqual([{ id: DELIVERY, channel: "PUSH", status: "HELD" }]);
			expect(prisma.argsOf("notificationDelivery.findMany")).toEqual([
				{
					where: {
						channel: { in: ["PUSH", "SMS"] },
						isDeleted: false,
						OR: [
							{ status: "HELD", reason: "quiet-hours", heldUntil: { lte: BigInt(NOW) } },
							{ status: "QUEUED", updatedAt: { lte: BigInt(NOW - 600_000) } },
						],
					},
					orderBy: { createdAt: "asc" },
					take: 10,
					select: { id: true, channel: true, status: true },
				},
			]);
		});

		it("gathers the digest emails due, skipping a vanished notification, recipient or account", async () => {
			prisma
				.answer("notificationDelivery.findMany", [
					{ id: "d-1", notificationId: NOTIFICATION, recipientUserId: USER },
					{ id: "d-2", notificationId: "gone", recipientUserId: USER },
					{ id: "d-3", notificationId: NOTIFICATION, recipientUserId: null },
					{ id: "d-4", notificationId: NOTIFICATION, recipientUserId: USER },
					{ id: "d-5", notificationId: NOTIFICATION, recipientUserId: USER },
					{ id: "d-6", notificationId: NOTIFICATION, recipientUserId: USER },
				])
				.answer("notification.findFirst", notificationRow(), null, notificationRow(), notificationRow(), notificationRow(), notificationRow())
				.answer("user.findUnique", { email: "ann@example.com", isDeleted: false }, null, { email: "ann@example.com", isDeleted: true }, { email: null, isDeleted: false })
				.answer("notificationSchedule.findFirst", { quietHoursEnabled: false, quietStartMinute: 0, quietEndMinute: 0, timeZone: "UTC", digestFrequency: "WEEKLY" }, null);

			const due = await store.dueDigestDeliveries(NOW, 10);

			expect(due).toMatchObject([
				{ deliveryId: "d-1", userId: USER, email: "ann@example.com", digestFrequency: "WEEKLY", notification: { id: NOTIFICATION } },
				{ deliveryId: "d-6", email: null, digestFrequency: "DAILY" },
			]);
			expect(prisma.argsOf("notificationDelivery.findMany")).toEqual([
				{
					where: { channel: "EMAIL", status: "HELD", reason: "digest", heldUntil: { lte: BigInt(NOW) }, isDeleted: false, recipientUserId: { not: null } },
					orderBy: { createdAt: "asc" },
					take: 10,
					select: { id: true, notificationId: true, recipientUserId: true },
				},
			]);
		});

		it("completes a digest's held deliveries together", async () => {
			await store.completeDigest(["d-1", "d-2"], { status: "SENT", providerMessageId: "m-1" }, NOW);

			expect(prisma.argsOf("notificationDelivery.updateMany")).toEqual([
				{
					where: { id: { in: ["d-1", "d-2"] }, status: "HELD" },
					data: { status: "SENT", reason: null, heldUntil: null, providerMessageId: "m-1", updatedAt: BigInt(NOW), sentAt: BigInt(NOW) },
				},
			]);
		});
	});

	describe("broadcast content", () => {
		const body = { type: "doc", content: [{ type: "image", attrs: { fileId: IMAGE, alt: "Menu" } }] };

		it("gives a tenant's broadcast its sender and its pictures' public addresses", async () => {
			prisma.answer("broadcast.findFirst", { body, tenantId: TENANT, status: "SENDING" }).answer("tenant.findFirst", { displayName: "Kopi" });

			const content = await store.broadcastContent(BROADCAST);

			expect(content).toMatchObject({ senderName: "Kopi", senderLogoUrl: null, stopped: false });
			expect(JSON.stringify(content?.richBody)).toContain("https://cdn.example.com/menu.png");
			expect(sources).toHaveBeenCalledWith([IMAGE]);
		});

		it("sends the platform's own broadcast, or a vanished tenant's, as the platform, and knows a stopped one", async () => {
			prisma.answer("broadcast.findFirst", { body, tenantId: null, status: "CANCELLED" }, { body, tenantId: TENANT, status: "FAILED" }, null);

			await expect(store.broadcastContent(BROADCAST)).resolves.toMatchObject({ senderName: "RewardHub", stopped: true });
			await expect(store.broadcastContent(BROADCAST)).resolves.toMatchObject({ senderName: "RewardHub", stopped: true });
			await expect(store.broadcastContent(BROADCAST)).resolves.toBeNull();
			expect(prisma.argsOf("tenant.findFirst")).toEqual([{ where: { id: TENANT }, select: { displayName: true } }]);
		});
	});

	it("applies record retention to inbox rows, deliveries and notifications", async () => {
		prisma
			.answer("inAppNotification.updateMany", { count: 2 }, { count: 3 })
			.answer("notificationDelivery.updateMany", { count: 4 })
			.answer("notification.updateMany", { count: 5 });

		await expect(store.applyRetention(NOW)).resolves.toEqual({ inApp: 5, deliveries: 4, notifications: 5 });
		const soft = { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: "system:notifications.retention", updatedAt: BigInt(NOW) };
		const cutoff = BigInt(NOW - RECORD_RETENTION_MS);
		expect(prisma.argsOf("inAppNotification.updateMany")).toEqual([
			{ where: { isDeleted: false, readAt: { lte: cutoff } }, data: soft },
			{ where: { isDeleted: false, readAt: null, createdAt: { lte: cutoff } }, data: soft },
		]);
		expect(prisma.argsOf("notificationDelivery.updateMany")).toEqual([{ where: { isDeleted: false, createdAt: { lte: cutoff } }, data: soft }]);
		expect(prisma.argsOf("notification.updateMany")).toEqual([{ where: { isDeleted: false, createdAt: { lte: cutoff } }, data: { ...soft, payload: {} } }]);
	});
});
