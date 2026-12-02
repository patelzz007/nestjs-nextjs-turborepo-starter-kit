import { epochMs, MERCHANT_CAPABILITY } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { mountWithRecorder } from "../../../../../../e2e/support/controller-harness";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { FixedClock } from "../../../../../platform/application/__tests__/fixed-clock";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { PlatformBroadcastImageFileAccessRule } from "../../../application/services/platform-broadcast-image-file-access.rule";
import { NotificationsTransactionalPortsFactory } from "../../adapters/transactional-email-requests.adapter";
import { TransactionalNotify } from "../../adapters/transactional-notify.adapter";
import { NotificationsFileRegistrations } from "../notifications-file-registrations";
import { NotificationsScopeFactory } from "../notifications-scope.factory";
import { PrismaBroadcastImageFiles } from "../prisma-broadcast-image-files";
import { PrismaBroadcastStore } from "../prisma-broadcast.store";
import { PrismaDemoNotificationsStore } from "../prisma-demo-notifications.store";
import { PrismaEmailLogRepository } from "../prisma-email-log.repository";
import { PrismaNotificationAccountStore } from "../prisma-notification-account.store";
import { PrismaNotificationStore } from "../prisma-notification.store";

const NOW = epochMs(1_800_000_000_000);

describe("NotificationsScopeFactory", () => {
	it("builds every notifications repository on the unit of work's transaction", async () => {
		const ports = await mountWithRecorder(NotificationsTransactionalPortsFactory, "provider");
		const prisma = new RecordingPrisma();
		const events = new TransactionalEventCollector();
		const factory = new NotificationsScopeFactory(ports.instance, "RewardHub", (stored: string | null): string | null => stored);

		const scope = factory.create(prisma.client, events);
		await ports.close();

		expect(scope.emailLogs).toBeInstanceOf(PrismaEmailLogRepository);
		expect(scope.notificationStore).toBeInstanceOf(PrismaNotificationStore);
		expect(scope.accountStore).toBeInstanceOf(PrismaNotificationAccountStore);
		expect(scope.broadcasts).toBeInstanceOf(PrismaBroadcastStore);
		expect(scope.broadcastImages).toBeInstanceOf(PrismaBroadcastImageFiles);
		expect(scope.notify).toBeInstanceOf(TransactionalNotify);
		expect(scope.events).toBe(events);
	});
});

describe("NotificationsFileRegistrations", () => {
	it("registers the tenant and platform picture rules and the in-use guard", async () => {
		const mounted = await mountWithRecorder(NotificationsFileRegistrations, "provider");
		const tenantRule = { categories: ["BROADCAST_IMAGE"] };
		mounted.recorder.answerNow("ruleFor", tenantRule);

		mounted.instance.onModuleInit();

		const [ruleFor, tenant, platform, guard] = mounted.recorder.calls;
		expect(ruleFor).toEqual({
			method: "ruleFor",
			args: [
				["BROADCAST_IMAGE"],
				{ manage: MERCHANT_CAPABILITY.manageBroadcasts, read: MERCHANT_CAPABILITY.viewBroadcasts, deniedMessage: "Your tenant role cannot write broadcasts" },
			],
		});
		expect(tenant).toEqual({ method: "register", args: [tenantRule] });
		const [platformRule] = platform?.args ?? [];
		expect(platformRule).toBeInstanceOf(PlatformBroadcastImageFileAccessRule);
		expect(guard?.method).toBe("register");
		expect(guard?.args).toMatchObject([{ categories: ["BROADCAST_IMAGE", "PLATFORM_BROADCAST_IMAGE"] }]);
		await mounted.close();
	});
});

describe("PrismaDemoNotificationsStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaDemoNotificationsStore(prisma.transactions(), new FixedClock(NOW));

	beforeEach(() => {
		prisma.reset();
	});

	it("finds the recipient by email, case-insensitively", async () => {
		prisma.answer("user.findFirst", { id: "u-1", email: "ann@example.com" }, null);

		await expect(store.findRecipient({ kind: "email", email: "ANN@example.com" })).resolves.toEqual({ kind: "found", userId: "u-1", email: "ann@example.com" });
		await expect(store.findRecipient({ kind: "email", email: "nobody@example.com" })).resolves.toEqual({ kind: "not-found" });
		expect(prisma.argsOf("user.findFirst")).toContainEqual({
			where: { email: { equals: "ANN@example.com", mode: "insensitive" }, isDeleted: false },
			select: { id: true, email: true },
		});
		expect(prisma.sqlOf("$executeRaw").join("")).toContain("set_config('app.system_operation'");
	});

	it("falls back to the only superadmin, and refuses none or several", async () => {
		const admin = { id: "u-1", email: "root@example.com" };
		prisma.answer("user.findMany", [admin], [], [admin, { id: "u-2", email: "other@example.com" }]);

		await expect(store.findRecipient({ kind: "sole-superadmin" })).resolves.toEqual({ kind: "found", userId: "u-1", email: "root@example.com" });
		await expect(store.findRecipient({ kind: "sole-superadmin" })).resolves.toEqual({ kind: "ambiguous", superadmins: "none" });
		await expect(store.findRecipient({ kind: "sole-superadmin" })).resolves.toEqual({ kind: "ambiguous", superadmins: "several" });
		expect(prisma.argsOf("user.findMany")).toContainEqual({
			where: { isSuperAdmin: true, isDeleted: false },
			select: { id: true, email: true },
			orderBy: { createdAt: "asc" },
			take: 2,
		});
	});

	it("picks the showcase photos and document, leaving out a file that cannot be attached", async () => {
		const file = { originalName: "a.png", mimeType: "image/png", sizeBytes: 1, imageWidth: 4000, imageHeight: 3000, publicPath: "/files/a.png", variants: [] };
		prisma.answer("storedFile.findMany", [file, { ...file, publicPath: null }], [{ ...file, originalName: "terms.pdf", mimeType: "application/pdf" }]);

		const attachments = await store.findShowcaseAttachments();

		expect(attachments).toMatchObject([
			{ name: "a.png", path: "/files/a.png" },
			{ name: "terms.pdf", mimeType: "application/pdf" },
		]);
		expect(prisma.argsOf("storedFile.findMany")).toMatchObject([
			{ where: { status: "READY", isDeleted: false, category: "REWARD_IMAGE", imageWidth: { gte: 3840 } }, take: 3 },
			{ where: { status: "READY", isDeleted: false, category: "NOTIFICATION_DOCUMENT" }, take: 1 },
		]);
	});

	it("runs demo work with the API's own notify on one transaction", async () => {
		const answer = await store.inTransaction(async (notify) => Promise.resolve(notify instanceof TransactionalNotify));

		expect(answer).toBe(true);
		expect(prisma.operations()).toEqual(["ensureConnected", "$transaction", "$executeRaw"]);
	});
});
