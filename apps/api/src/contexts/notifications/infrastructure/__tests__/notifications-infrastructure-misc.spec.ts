import { createHmac } from "node:crypto";

import { Logger } from "@nestjs/common";
import { epochMs, type EmailLogUpdatedEvent } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountWithRecorder } from "../../../../../e2e/support/controller-harness";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { systemActor } from "../../../../platform/application/actor-context";
import { EmailAttemptFinalized } from "../../domain/events/email-log-updated.event";
import { EmailRequested } from "../../domain/events/email-requested.event";
import { destinationHash } from "../../domain/policies/mask-destination";
import { InvalidUnsubscribeTokenError, SignedUnsubscribeLinks } from "../crypto/unsubscribe-links";
import { NotificationsIntegrationEventsMapper } from "../outbox/notifications-integration-events.mapper";
import { notificationsEraser } from "../personal-data/notifications-erasure";
import { NotificationsPersonalDataExporter } from "../personal-data/notifications-personal-data.exporter";
import { BullMqBroadcastQueue, InlineBroadcastQueue } from "../queue/broadcast-queues";
import { BullMqNotificationQueues } from "../queue/bullmq-notification-queues";
import { InlineNotificationQueues } from "../queue/inline-notification-queues";
import { RedisInAppSignal } from "../signals/redis-in-app-signal";

const USER = "11111111-1111-4111-8111-111111111111";
const TENANT = "33333333-3333-4333-8333-333333333333";
const ROW_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROW_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ROW_C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ACTOR = systemActor("privacy.account.erase", "job", null, "test", USER);

/** Lets the work `setImmediate` scheduled run. */
function nextTurn(): Promise<void> {
	return new Promise<void>((resolve) => {
		setImmediate(resolve);
	});
}

describe("SignedUnsubscribeLinks", () => {
	const links = new SignedUnsubscribeLinks("secret", "https://app.example.com/unsubscribe", "https://api.example.com/one-click");
	const tokenOf = (url: string): string => new URL(url).searchParams.get("token") ?? "";

	it("signs a user's link to the page and the one-click endpoint with the same token, and verifies it", () => {
		const { pageUrl, oneClickUrl } = links.forUser(USER, "MARKETING", TENANT);

		expect(pageUrl.startsWith("https://app.example.com/unsubscribe?token=")).toBe(true);
		expect(tokenOf(oneClickUrl)).toBe(tokenOf(pageUrl));
		expect(links.verify(tokenOf(pageUrl))).toEqual({ kind: "user", userId: USER, category: "MARKETING", tenantId: TENANT });
	});

	it("signs a contact point's link by the hash of its address", () => {
		expect(links.verify(tokenOf(links.forContactPoint("+60123456789").pageUrl))).toEqual({ kind: "contact-point", destinationHash: destinationHash("+60123456789") });
	});

	it("refuses a token that is malformed, signed with another secret or tampered with", () => {
		const token = tokenOf(links.forUser(USER, "MARKETING", null).pageUrl);
		const other = new SignedUnsubscribeLinks("another", "https://a", "https://b");

		expect(() => links.verify("no-dot")).toThrow(InvalidUnsubscribeTokenError);
		expect(() => links.verify(`${token}.extra`)).toThrow(InvalidUnsubscribeTokenError);
		expect(() => links.verify(`${token}x`)).toThrow(InvalidUnsubscribeTokenError);
		expect(() => other.verify(token)).toThrow("This unsubscribe link is not valid");
	});

	it("refuses a correctly signed token whose payload is not a target", () => {
		const key = createHmac("sha256", "secret").update("notifications.unsubscribe.v1").digest();
		const payload = Buffer.from(JSON.stringify({ kind: "unknown" })).toString("base64url");
		const signature = createHmac("sha256", key).update(payload).digest("base64url");

		expect(() => links.verify(`${payload}.${signature}`)).toThrow(InvalidUnsubscribeTokenError);
	});
});

describe("notification queues", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("queues fan-out and channel work on BullMQ by row id", async () => {
		const mounted = await mountWithRecorder(BullMqNotificationQueues, "provider");

		await mounted.instance.fanOut(ROW_A);
		await mounted.instance.deliver("PUSH", ROW_B);
		await mounted.instance.deliver("SMS", ROW_C);

		expect(mounted.recorder.callsTo("add")).toMatchObject([
			["fan-out", { notificationId: ROW_A }, { jobId: ROW_A }],
			["deliver", { deliveryId: ROW_B }, { jobId: ROW_B }],
			["deliver", { deliveryId: ROW_C }, { jobId: ROW_C }],
		]);
		await mounted.close();
	});

	it("runs fan-out and delivery in this process after the caller, logging a failure", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
		const queues = new InlineNotificationQueues();
		await queues.fanOut("before-bind");
		await queues.deliver("PUSH", "before-bind");
		const fanOut = vi.fn<(id: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("boom"));
		const deliver = vi.fn<(channel: "PUSH" | "SMS", id: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("boom"));
		queues.bind({ fanOut }, { deliver });

		await queues.fanOut("n-1");
		await queues.fanOut("n-2");
		await queues.deliver("SMS", "d-1");
		await queues.deliver("SMS", "d-2");
		await nextTurn();
		await nextTurn();

		expect(fanOut.mock.calls).toEqual([["n-1"], ["n-2"]]);
		expect(deliver.mock.calls).toEqual([
			["SMS", "d-1"],
			["SMS", "d-2"],
		]);
		expect(warn).toHaveBeenCalledTimes(2);
	});

	it("starts a broadcast on BullMQ once, or in this process without Redis", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
		const mounted = await mountWithRecorder(BullMqBroadcastQueue, "provider");
		await mounted.instance.start(ROW_A);
		expect(mounted.recorder.callsTo("add")).toMatchObject([["send", { broadcastId: ROW_A }, { jobId: ROW_A }]]);
		await mounted.close();

		const inline = new InlineBroadcastQueue();
		await inline.start("before-bind");
		const send = vi.fn<(id: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("boom"));
		inline.bind(send);
		await inline.start("b-2");
		await inline.start("b-3");
		await nextTurn();
		await nextTurn();

		expect(send.mock.calls).toEqual([["b-2"], ["b-3"]]);
		expect(warn).toHaveBeenCalledTimes(1);
	});
});

describe("RedisInAppSignal", () => {
	it("routes a signal to the person's streams on that surface, in this process without Redis", async () => {
		const signals = new RedisInAppSignal(createTestTypedConfig(), null, null);
		await signals.onModuleInit();
		const customer = vi.fn();
		const merchant = vi.fn();
		const unsubscribe = signals.subscribe(USER, "CUSTOMER", customer);
		signals.subscribe(USER, "MERCHANT", merchant);

		await signals.publish(USER, { surface: "CUSTOMER", unread: 2 });
		unsubscribe();
		await signals.publish(USER, { surface: "CUSTOMER", unread: 3 });

		expect(customer.mock.calls).toEqual([[{ surface: "CUSTOMER", unread: 2 }]]);
		expect(merchant).not.toHaveBeenCalled();
		await signals.onModuleDestroy();
	});
});

describe("notifications personal data", () => {
	it("exports the person's choices, inbox, devices and consents, never a device token", async () => {
		const prisma = new RecordingPrisma();
		prisma
			.answer("notificationPreference.findMany", [{ id: "p-1", createdAt: BigInt(1) }])
			.answer("notificationSchedule.findMany", [])
			.answer("inAppNotification.findMany", [{ id: "i-1" }, { id: "i-2" }])
			.answer("pushDevice.findMany", [{ id: "d-1" }])
			.answer("marketingConsent.findMany", [{ id: "c-1" }]);
		const exporter = new NotificationsPersonalDataExporter(prisma.transactions());

		const section = await exporter.export({ actor: ACTOR, userId: USER });

		expect(exporter.section).toBe("notifications");
		expect(section).toMatchObject({ records: 5, data: { preferences: [{ id: "p-1", createdAt: 1 }], quietHours: [], pushDevices: [{ id: "d-1" }] } });
		expect(prisma.argsOf("pushDevice.findMany")).toEqual([{ where: { userId: USER }, omit: { tokenCiphertext: true, tokenHash: true }, orderBy: { createdAt: "asc" } }]);
	});

	it("erases the inbox, choices, quiet hours and devices, summing what went", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("inAppNotification.deleteMany", { count: 3 }).answer("notificationPreference.deleteMany", { count: 2 }).answer("pushDevice.deleteMany", { count: 1 });
		const eraser = notificationsEraser(prisma.transactions());

		await expect(eraser.erase({ userId: USER, email: "ann@example.com", actor: ACTOR })).resolves.toBe(6);
		expect(eraser.section).toBe("notifications");
		expect(prisma.argsOf("notificationSchedule.deleteMany")).toEqual([{ where: { userId: USER } }]);
	});
});

describe("NotificationsIntegrationEventsMapper", () => {
	it("publishes an attempt's outcome as email.log.updated, and nothing for a request", () => {
		const mapper = new NotificationsIntegrationEventsMapper();
		const attempt: EmailLogUpdatedEvent = { templateKey: "welcome", status: "sent", resendId: null, error: null, durationMs: null };

		expect(mapper.map(new EmailAttemptFinalized(epochMs(1), "log-1", attempt))).toEqual({ type: "email.log.updated", payload: attempt });
		expect(mapper.map(new EmailRequested(epochMs(1), "log-1", "outbox-1"))).toBeNull();
	});
});
