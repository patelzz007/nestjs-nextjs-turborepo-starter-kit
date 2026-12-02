import {
	InAppNotificationListQuerySchema,
	NotificationDeliveryListQuerySchema,
	NotificationSuppressionListQuerySchema,
	type NotificationDeliveryListQuery,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { ADMIN_PANEL_ROLE_NAMES } from "../../../../authorization/public-api";
import type { ConsentRecord, NewPushDevice, PushDeviceTouch } from "../../../application/ports/notification-account-store.port";
import { PLATFORM_PREFERENCE_KEY } from "../../../domain/policies/notification-rules";
import { buildInAppNotificationListWhere, PrismaNotificationAccountStore } from "../prisma-notification-account.store";

const NOW = 1_800_000_000_000;
const USER = "11111111-1111-4111-8111-111111111111";
const TENANT = "33333333-3333-4333-8333-333333333333";
const NOTIFICATION = "55555555-5555-4555-8555-555555555555";
const DELIVERY = "66666666-6666-4666-8666-666666666666";
const DEVICE = "77777777-7777-4777-8777-777777777777";
const SUPPRESSION = "88888888-8888-4888-8888-888888888888";
const ROW_BASE = { createdAt: BigInt(NOW), updatedAt: BigInt(NOW), isDeleted: false, deletedAt: null };
const ATTACHMENT = { name: "menu.png", mimeType: "image/png", sizeBytes: 10, width: 4, height: 3, path: "/files/menu.png", previewPath: "/files/menu-small.png" };

function inAppRow(overrides: object = {}): object {
	return {
		...ROW_BASE,
		id: "in-app-1",
		notificationId: NOTIFICATION,
		userId: USER,
		tenantId: TENANT,
		surface: "CUSTOMER",
		typeKey: "reward.claimed",
		category: "TRANSACTIONAL",
		title: "Claimed",
		body: "You claimed it",
		richBody: null,
		link: null,
		icon: null,
		senderName: null,
		senderLogoUrl: null,
		attachment: null,
		groupKey: null,
		groupCount: 1,
		broadcastId: null,
		readAt: null,
		archivedAt: null,
		...overrides,
	};
}

function deliveryRow(overrides: object = {}): object {
	return {
		...ROW_BASE,
		id: DELIVERY,
		notificationId: NOTIFICATION,
		typeKey: "reward.claimed",
		channel: "PUSH",
		status: "FAILED",
		reason: null,
		tenantId: TENANT,
		recipientUserId: USER,
		maskedDestination: null,
		attempts: 1,
		providerMessageId: null,
		lastError: "boom",
		heldUntil: null,
		sentAt: null,
		deliveredAt: null,
		openedAt: null,
		...overrides,
	};
}

function suppressionRow(overrides: object = {}): object {
	return { ...ROW_BASE, id: SUPPRESSION, channel: "EMAIL", maskedDestination: "a***@example.com", cause: "HARD_BOUNCE", liftedAt: null, liftReason: null, ...overrides };
}

function deviceRow(overrides: object = {}): object {
	return {
		...ROW_BASE,
		id: DEVICE,
		userId: USER,
		platform: "ANDROID",
		surface: "MERCHANT",
		tokenCiphertext: "token",
		installationIdCiphertext: null,
		deviceLabel: "Pixel",
		appVersion: "1.2.3",
		deviceSessionId: "session-1",
		lastSeenAt: BigInt(NOW),
		...overrides,
	};
}

describe("buildInAppNotificationListWhere", () => {
	it("scopes to the person's surface and adds each filter", () => {
		const query = InAppNotificationListQuerySchema.parse({
			surface: "CUSTOMER",
			filter: { readAt: { isNull: "true" }, archivedAt: { gte: String(NOW) }, category: { eq: "MARKETING" } },
		});

		expect(buildInAppNotificationListWhere(USER, query)).toEqual({
			AND: [{ userId: USER, surface: "CUSTOMER", isDeleted: false }, { readAt: { equals: null } }, { archivedAt: { gte: NOW } }, { category: { equals: "MARKETING" } }],
		});
	});
});

describe("PrismaNotificationAccountStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaNotificationAccountStore(prisma.client, (stored: string | null): string | null => (stored === null ? null : `https://api.example.com${stored}`));

	beforeEach(() => {
		prisma.reset();
	});

	describe("inbox", () => {
		it("pages the inbox with rich bodies, attachments and read times mapped", async () => {
			prisma.answer("inAppNotification.count", 3).answer("inAppNotification.findMany", [
				inAppRow({
					richBody: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hi" }] }] },
					attachment: ATTACHMENT,
					readAt: BigInt(NOW),
					archivedAt: BigInt(NOW),
					deletedAt: BigInt(NOW),
				}),
				inAppRow({ id: "in-app-2", richBody: { type: "not-a-doc" } }),
			]);

			const page = await store.listInbox(USER, InAppNotificationListQuerySchema.parse({ surface: "CUSTOMER", limit: 2 }));

			expect(page.items).toMatchObject([
				{
					id: "in-app-1",
					richBody: { type: "doc" },
					attachment: { url: "https://api.example.com/files/menu.png", previewUrl: "https://api.example.com/files/menu-small.png" },
					readAt: NOW,
					archivedAt: NOW,
					deletedAt: NOW,
				},
				{ id: "in-app-2", richBody: null, attachment: null, readAt: null },
			]);
			prisma.reset();
			prisma.answer("inAppNotification.count", 1).answer("inAppNotification.findMany", [inAppRow({ id: "in-app-3", createdAt: BigInt(NOW - 1) })]);

			const next = await store.listInbox(USER, InAppNotificationListQuerySchema.parse({ surface: "CUSTOMER", limit: 2, cursor: page.nextCursor }));

			expect(next.items).toMatchObject([{ id: "in-app-3" }]);
			expect(prisma.argsOf("inAppNotification.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
		});

		it("marks a selection or the whole surface read, answering each notification once", async () => {
			prisma.answer("inAppNotification.findMany", [{ notificationId: NOTIFICATION }, { notificationId: NOTIFICATION }, { notificationId: null }], []);

			await expect(store.markRead(USER, "CUSTOMER", ["in-app-1"], NOW)).resolves.toEqual([NOTIFICATION]);
			await expect(store.markRead(USER, "MERCHANT", "all", NOW)).resolves.toEqual([]);
			expect(prisma.argsOf("inAppNotification.updateMany")).toEqual([
				{ where: { userId: USER, surface: "CUSTOMER", readAt: null, isDeleted: false, id: { in: ["in-app-1"] } }, data: { readAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
				{ where: { userId: USER, surface: "MERCHANT", readAt: null, isDeleted: false }, data: { readAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
			]);
		});

		it("marks notifications read across surfaces, and nothing for none", async () => {
			await store.markNotificationsRead(USER, [], NOW);
			await store.markNotificationsRead(USER, [NOTIFICATION], NOW);

			expect(prisma.argsOf("inAppNotification.updateMany")).toEqual([
				{ where: { userId: USER, notificationId: { in: [NOTIFICATION] }, readAt: null }, data: { readAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
			]);
		});

		it("archives inbox rows, reading them too", async () => {
			await store.archive(USER, ["in-app-1"], NOW);

			expect(prisma.argsOf("inAppNotification.updateMany")).toEqual([
				{ where: { userId: USER, id: { in: ["in-app-1"] }, archivedAt: null }, data: { archivedAt: BigInt(NOW), readAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
			]);
		});

		it("records a push being opened and reads its notification", async () => {
			prisma.answer("notificationDelivery.findFirst", { notificationId: NOTIFICATION }, null);

			await expect(store.markPushOpened(USER, DELIVERY, NOW)).resolves.toBe(NOTIFICATION);
			await expect(store.markPushOpened(USER, DELIVERY, NOW)).resolves.toBeNull();
			expect(prisma.operations()).toEqual([
				"notificationDelivery.findFirst",
				"notificationDelivery.updateMany",
				"inAppNotification.updateMany",
				"notificationDelivery.findFirst",
			]);
			expect(prisma.argsOf("notificationDelivery.updateMany")).toEqual([{ where: { id: DELIVERY, openedAt: null }, data: { openedAt: BigInt(NOW), updatedAt: BigInt(NOW) } }]);
		});

		it("counts the unread inbox", async () => {
			prisma.answer("inAppNotification.count", 2);

			await expect(store.unreadCount(USER, "ADMIN")).resolves.toBe(2);
		});
	});

	describe("preferences, schedule and consent", () => {
		it("reads and upserts preferences", async () => {
			prisma.answer("notificationPreference.findMany", [{ tenantKey: TENANT, category: "MARKETING", channel: "PUSH", enabled: true }]);

			await expect(store.preferences(USER)).resolves.toEqual([{ tenantKey: TENANT, category: "MARKETING", channel: "PUSH", enabled: true }]);
			await store.savePreferences(USER, TENANT, [{ category: "MARKETING", channel: "PUSH", enabled: false }], NOW);

			expect(prisma.argsOf("notificationPreference.upsert")).toEqual([
				{
					where: { userId_tenantKey_category_channel: { userId: USER, tenantKey: TENANT, category: "MARKETING", channel: "PUSH" } },
					create: { userId: USER, tenantKey: TENANT, category: "MARKETING", channel: "PUSH", enabled: false, createdBy: USER, updatedBy: USER },
					update: { enabled: false, updatedAt: BigInt(NOW), updatedBy: USER, isDeleted: false, deletedAt: null, deletedBy: null },
				},
			]);
		});

		it("reads and upserts the schedule", async () => {
			const schedule = { quietHoursEnabled: true, quietStartMinute: 1320, quietEndMinute: 420, timeZone: "UTC", digestFrequency: "DAILY" };
			prisma.answer("notificationSchedule.findFirst", schedule, null);

			await expect(store.schedule(USER)).resolves.toEqual(schedule);
			await expect(store.schedule(USER)).resolves.toBeNull();
			await store.saveSchedule(USER, { quietHoursEnabled: false, quietStartMinute: 0, quietEndMinute: 0, timeZone: "UTC", digestFrequency: "OFF" }, NOW);

			expect(prisma.argsOf("notificationSchedule.upsert")).toEqual([
				{
					where: { userId: USER },
					create: {
						userId: USER,
						quietHoursEnabled: false,
						quietStartMinute: 0,
						quietEndMinute: 0,
						timeZone: "UTC",
						digestFrequency: "OFF",
						createdBy: USER,
						updatedBy: USER,
					},
					update: { quietHoursEnabled: false, quietStartMinute: 0, quietEndMinute: 0, timeZone: "UTC", digestFrequency: "OFF", updatedAt: BigInt(NOW), updatedBy: USER },
				},
			]);
		});

		it("keeps the latest consent of the platform and each tenant", async () => {
			prisma.answer("marketingConsent.findMany", [
				{ tenantId: null, granted: true },
				{ tenantId: TENANT, granted: true },
				{ tenantId: TENANT, granted: false },
			]);

			await expect(store.latestConsents(USER)).resolves.toEqual(
				new Map([
					[PLATFORM_PREFERENCE_KEY, true],
					[TENANT, false],
				]),
			);
		});

		it("records a consent", async () => {
			const record: ConsentRecord = { userId: USER, scope: "TENANT", tenantId: TENANT, granted: true, source: "SETTINGS", wordingVersion: "v1", ip: null, userAgent: null };
			await store.recordConsent(record, NOW);

			expect(prisma.argsOf("marketingConsent.create")).toEqual([{ data: { ...record, occurredAt: BigInt(NOW), createdBy: USER, updatedBy: USER } }]);
		});
	});

	describe("tenant links and account facts", () => {
		it("names each tenant a customer is linked to", async () => {
			prisma
				.answer("tenantCustomer.findMany", [
					{ tenantId: TENANT, leftAt: null },
					{ tenantId: "gone", leftAt: BigInt(NOW) },
				])
				.answer("tenant.findMany", [{ id: TENANT, displayName: "Kopi" }]);

			await expect(store.tenantLinks(USER)).resolves.toEqual([
				{ tenantId: TENANT, tenantName: "Kopi", leftAt: null },
				{ tenantId: "gone", tenantName: "", leftAt: NOW },
			]);
		});

		it("leaves a tenant once", async () => {
			prisma.answer("tenantCustomer.updateMany", { count: 1 }, { count: 0 });

			await expect(store.leaveTenant(USER, TENANT, NOW)).resolves.toBe(true);
			await expect(store.leaveTenant(USER, TENANT, NOW)).resolves.toBe(false);
		});

		it("knows a verified phone", async () => {
			prisma.answer("user.findUnique", { phoneVerifiedAt: BigInt(NOW) }, { phoneVerifiedAt: null }, null);

			await expect(store.phoneVerified(USER)).resolves.toBe(true);
			await expect(store.phoneVerified(USER)).resolves.toBe(false);
			await expect(store.phoneVerified(USER)).resolves.toBe(false);
		});

		it("knows who uses the admin panel", async () => {
			prisma.answer("user.findFirst", { id: USER }, null);

			await expect(store.usesAdminPanel(USER)).resolves.toBe(true);
			await expect(store.usesAdminPanel(USER)).resolves.toBe(false);
			expect(prisma.argsOf("user.findFirst")).toContainEqual({
				where: {
					id: USER,
					isDeleted: false,
					OR: [{ isSuperAdmin: true }, { userRoles: { some: { isDeleted: false, role: { name: { in: [...ADMIN_PANEL_ROLE_NAMES] }, tenantId: null, isDeleted: false } } } }],
				},
				select: { id: true },
			});
		});

		it("reads a tenant's name", async () => {
			prisma.answer("tenant.findFirst", { displayName: "Kopi" }, null);

			await expect(store.tenantName(TENANT)).resolves.toBe("Kopi");
			await expect(store.tenantName(TENANT)).resolves.toBeNull();
		});
	});

	describe("devices", () => {
		it("lists devices, marking the current session's", async () => {
			prisma.answer("pushDevice.findMany", [deviceRow(), deviceRow({ id: "other", deviceSessionId: "session-2" })]);

			await expect(store.listDevices(USER, "session-1")).resolves.toMatchObject([
				{ id: DEVICE, isCurrentSession: true, lastSeenAt: NOW, platform: "ANDROID" },
				{ id: "other", isCurrentSession: false },
			]);
			prisma.reset();
			prisma.answer("pushDevice.findMany", [deviceRow()]);
			await expect(store.listDevices(USER, null)).resolves.toMatchObject([{ isCurrentSession: false }]);
		});

		it("lists the active devices oldest first", async () => {
			prisma.answer("pushDevice.findMany", [deviceRow()]);

			await expect(store.activeDevices(USER)).resolves.toEqual([
				{ id: DEVICE, platform: "ANDROID", surface: "MERCHANT", tokenCiphertext: "token", installationIdCiphertext: null, deviceLabel: "Pixel", lastSeenAt: NOW },
			]);
			expect(prisma.argsOf("pushDevice.findMany")).toEqual([{ where: { userId: USER, revokedAt: null, isDeleted: false }, orderBy: { lastSeenAt: "asc" } }]);
		});

		it("finds a device by its token hash", async () => {
			prisma.answer("pushDevice.findFirst", { id: DEVICE, userId: USER });

			await expect(store.findDeviceByTokenHash("hash")).resolves.toEqual({ id: DEVICE, userId: USER });
			expect(prisma.argsOf("pushDevice.findFirst")).toEqual([{ where: { tokenHash: "hash", revokedAt: null, isDeleted: false }, select: { id: true, userId: true } }]);
		});

		it("inserts and touches a device", async () => {
			const device: NewPushDevice = {
				id: DEVICE,
				userId: USER,
				deviceSessionId: "session-1",
				platform: "IOS",
				surface: "CUSTOMER",
				tokenCiphertext: "t",
				tokenHash: "h",
				installationIdCiphertext: null,
				deviceLabel: null,
				appVersion: null,
			};
			const touch: PushDeviceTouch = { deviceSessionId: "session-2", surface: "CUSTOMER", deviceLabel: null, appVersion: "2.0.0", installationIdCiphertext: null };
			await store.insertDevice(device, NOW);
			await store.touchDevice(DEVICE, touch, NOW);

			expect(prisma.argsOf("pushDevice.create")).toEqual([{ data: { ...device, lastSeenAt: BigInt(NOW), createdBy: USER, updatedBy: USER } }]);
			expect(prisma.argsOf("pushDevice.update")).toEqual([{ where: { id: DEVICE }, data: { ...touch, lastSeenAt: BigInt(NOW), updatedAt: BigInt(NOW) } }]);
		});

		it("revokes a device of its owner, or any device as an operator", async () => {
			prisma.answer("pushDevice.updateMany", { count: 1 }, { count: 0 });

			await expect(store.revokeDevice(DEVICE, USER, "signed-out", NOW)).resolves.toBe(true);
			await expect(store.revokeDevice(DEVICE, null, "admin", NOW)).resolves.toBe(false);
			expect(prisma.argsOf("pushDevice.updateMany")).toEqual([
				{ where: { id: DEVICE, revokedAt: null, userId: USER }, data: { revokedAt: BigInt(NOW), revokedReason: "signed-out", updatedAt: BigInt(NOW) } },
				{ where: { id: DEVICE, revokedAt: null }, data: { revokedAt: BigInt(NOW), revokedReason: "admin", updatedAt: BigInt(NOW) } },
			]);
		});

		it("reads one device", async () => {
			prisma.answer("pushDevice.findFirst", deviceRow(), null);

			await expect(store.device(DEVICE)).resolves.toMatchObject({ id: DEVICE, isCurrentSession: false });
			await expect(store.device(DEVICE)).resolves.toBeNull();
		});
	});

	describe("deliveries", () => {
		const filtered: NotificationDeliveryListQuery = NotificationDeliveryListQuerySchema.parse({
			filter: {
				channel: { eq: "PUSH" },
				status: { eq: "FAILED" },
				reason: { eq: "quiet-hours" },
				typeKey: { eq: "reward.claimed" },
				tenantId: { eq: TENANT },
				createdAt: { gte: String(NOW) },
			},
		});

		it("lists every tenant's deliveries for the platform with every filter, mapping each row", async () => {
			prisma
				.answer("notificationDelivery.count", 2)
				.answer("notificationDelivery.findMany", [
					deliveryRow({ reason: "quiet-hours", heldUntil: BigInt(NOW), sentAt: BigInt(NOW), deliveredAt: BigInt(NOW), openedAt: BigInt(NOW) }),
					deliveryRow({ id: "d-2", reason: "an-old-reason" }),
				]);

			const page = await store.listDeliveries(filtered, null);

			expect(page.items).toMatchObject([
				{ reason: "quiet-hours", heldUntil: NOW, sentAt: NOW, deliveredAt: NOW, openedAt: NOW },
				{ id: "d-2", reason: null, heldUntil: null },
			]);
			expect(prisma.argsOf("notificationDelivery.count")).toEqual([
				{
					where: {
						AND: [
							{ isDeleted: false },
							{ channel: { equals: "PUSH" } },
							{ status: { equals: "FAILED" } },
							{ reason: { equals: "quiet-hours" } },
							{ typeKey: { equals: "reward.claimed" } },
							{ tenantId: { equals: TENANT } },
							{ createdAt: { gte: NOW } },
						],
					},
				},
			]);
		});

		it("keeps a tenant to its own deliveries, ignoring a tenant filter, and continues after a cursor", async () => {
			prisma.answer("notificationDelivery.count", 2).answer("notificationDelivery.findMany", [deliveryRow()]);
			const first = await store.listDeliveries(NotificationDeliveryListQuerySchema.parse({ limit: 1, filter: { tenantId: { eq: TENANT } } }), TENANT);
			expect(prisma.argsOf("notificationDelivery.count")).toEqual([{ where: { AND: [{ isDeleted: false, tenantId: TENANT }] } }]);
			prisma.reset();
			prisma.answer("notificationDelivery.count", 1).answer("notificationDelivery.findMany", [deliveryRow({ id: "d-2", createdAt: BigInt(NOW - 1) })]);

			const next = await store.listDeliveries(NotificationDeliveryListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }), TENANT);

			expect(next.items).toMatchObject([{ id: "d-2" }]);
			expect(prisma.argsOf("notificationDelivery.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
		});

		it("queues a failed push or SMS delivery again and reads it back", async () => {
			prisma
				.answer("notificationDelivery.updateMany", { count: 1 }, { count: 1 }, { count: 0 })
				.answer("notificationDelivery.findUnique", deliveryRow({ status: "QUEUED" }), null);

			await expect(store.retryDelivery(DELIVERY, NOW)).resolves.toMatchObject({ id: DELIVERY, status: "QUEUED" });
			await expect(store.retryDelivery(DELIVERY, NOW)).resolves.toBeNull();
			await expect(store.retryDelivery(DELIVERY, NOW)).resolves.toBeNull();
			expect(prisma.argsOf("notificationDelivery.updateMany")).toContainEqual({
				where: { id: DELIVERY, status: "FAILED", channel: { in: ["PUSH", "SMS"] } },
				data: { status: "QUEUED", reason: null, lastError: null, attempts: 0, updatedAt: BigInt(NOW) },
			});
			expect(prisma.argsOf("notificationDelivery.findUnique")).toHaveLength(2);
		});

		it("applies a provider's delivery status, stamping the delivered time", async () => {
			await store.applyProviderStatus("m-1", "DELIVERED", null, NOW);
			await store.applyProviderStatus("m-1", "FAILED", "bounced", NOW);

			expect(prisma.argsOf("notificationDelivery.updateMany")).toEqual([
				{
					where: { providerMessageId: "m-1", status: { in: ["SENT", "SENDING", "QUEUED"] } },
					data: { status: "DELIVERED", lastError: null, updatedAt: BigInt(NOW), deliveredAt: BigInt(NOW) },
				},
				{ where: { providerMessageId: "m-1", status: { in: ["SENT", "SENDING", "QUEUED"] } }, data: { status: "FAILED", lastError: "bounced", updatedAt: BigInt(NOW) } },
			]);
		});
	});

	describe("suppressions", () => {
		it("lists suppressions with every filter and continues after a cursor", async () => {
			prisma.answer("notificationSuppression.count", 2).answer("notificationSuppression.findMany", [suppressionRow({ liftedAt: BigInt(NOW), liftReason: "fixed" })]);

			const first = await store.listSuppressions(
				NotificationSuppressionListQuerySchema.parse({ limit: 1, filter: { channel: { eq: "EMAIL" }, cause: { eq: "HARD_BOUNCE" }, liftedAt: { isNull: "false" } } }),
			);

			expect(first.items).toMatchObject([{ liftedAt: NOW, liftReason: "fixed", cause: "HARD_BOUNCE" }]);
			expect(prisma.argsOf("notificationSuppression.count")).toEqual([
				{ where: { AND: [{ isDeleted: false }, { channel: { equals: "EMAIL" } }, { cause: { equals: "HARD_BOUNCE" } }, { liftedAt: { not: null } }] } },
			]);
			prisma.reset();
			prisma.answer("notificationSuppression.count", 1).answer("notificationSuppression.findMany", [suppressionRow({ id: "s-2", createdAt: BigInt(NOW - 1) })]);

			const next = await store.listSuppressions(NotificationSuppressionListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

			expect(next.items).toMatchObject([{ id: "s-2", liftedAt: null }]);
		});

		it("lifts an active suppression and reads it back", async () => {
			prisma
				.answer("notificationSuppression.updateMany", { count: 1 }, { count: 1 }, { count: 0 })
				.answer("notificationSuppression.findUnique", suppressionRow({ liftedAt: BigInt(NOW) }), null);

			await expect(store.liftSuppression(SUPPRESSION, "fixed", "admin", NOW)).resolves.toMatchObject({ liftedAt: NOW });
			await expect(store.liftSuppression(SUPPRESSION, "fixed", "admin", NOW)).resolves.toBeNull();
			await expect(store.liftSuppression(SUPPRESSION, "fixed", "admin", NOW)).resolves.toBeNull();
			expect(prisma.argsOf("notificationSuppression.updateMany")).toContainEqual({
				where: { id: SUPPRESSION, liftedAt: null, isDeleted: false },
				data: { liftedAt: BigInt(NOW), liftedBy: "admin", liftReason: "fixed", updatedAt: BigInt(NOW), updatedBy: "admin" },
			});
		});

		it("suppresses a destination once", async () => {
			prisma.answer("notificationSuppression.count", 0, 1);

			await store.suppress("EMAIL", "hash", "a***@example.com", "COMPLAINT", NOW);
			await store.suppress("EMAIL", "hash", "a***@example.com", "COMPLAINT", NOW);

			expect(prisma.argsOf("notificationSuppression.create")).toEqual([
				{ data: { channel: "EMAIL", destinationHash: "hash", maskedDestination: "a***@example.com", cause: "COMPLAINT", createdAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
			]);
		});
	});
});
