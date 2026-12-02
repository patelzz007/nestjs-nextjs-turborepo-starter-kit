import { NotFoundException } from "@nestjs/common";
import { firstValueFrom, take } from "rxjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { describeRoutes, mountWithRecorder, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { SendTestEmailCommand } from "../../../application/commands/send-test-email/send-test-email.command";
import { BroadcastReportController } from "../broadcast-report.controller";
import { BroadcastReportsAdminController } from "../broadcast-reports-admin.controller";
import { BroadcastsAdminController } from "../broadcasts-admin.controller";
import { EmailPreviewController } from "../email-preview.controller";
import { EmailWebhookController } from "../email-webhook.controller";
import { NotificationUnsubscribeController, TwilioWebhooksController } from "../notification-webhooks.controller";
import { NotificationsAdminController } from "../notifications-admin.controller";
import { NOTIFICATIONS_STREAM_KEEPALIVE_MS, NotificationsController } from "../notifications.controller";
import { TenantBroadcastsController } from "../tenant-broadcasts.controller";
import { TenantNotificationsController } from "../tenant-notifications.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the services' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const MERCHANT = { kind: "user", userId: "user-1", tenantId: "org-1", tenantSlug: "brew-and-bean" };
const SLUG = { tenantSlug: "brew-and-bean" };
const QUERY = { page: 1 };
const BROADCAST_ID = "0199d0c0-0000-7000-8000-0000000000b1";
const DRAFT = { title: "Weekend offer" };
const AUDIENCE = { kind: "everyone" };
const OK = { ok: true };
const TENANT = { kind: "tenant", tenantId: MERCHANT.tenantId };
const PLATFORM = { kind: "platform" };

/** A full actor, for the routes that build a command from it (the command's own constructor is typed). */
const USER_ACTOR: ActorContext = {
	kind: "user",
	userId: "user-1",
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const SYSTEM_ACTOR: ActorContext = systemActor("notifications.inbox", "job", null, "stream probe", null);

describeRoutes(NotificationsController, "controller", [
	{ handler: "inbox", args: [ACTOR, QUERY], calls: "listInbox", with: [ACTOR, QUERY] },
	{ handler: "unreadCount", args: [ACTOR, { surface: "CUSTOMER" }], calls: "unreadCount", with: [ACTOR, "CUSTOMER"], answer: 3, replies: { unread: 3 } },
	{ handler: "read", args: [ACTOR, { notificationIds: ["n-1"] }], calls: "markRead", with: [ACTOR, { notificationIds: ["n-1"] }], replies: OK },
	{ handler: "archive", args: [ACTOR, { notificationIds: ["n-1"] }], calls: "archive", with: [ACTOR, ["n-1"]], replies: OK },
	{ handler: "preferences", args: [ACTOR, { tenantId: "org-1" }], calls: "preferences", with: [ACTOR, "org-1"] },
	{ handler: "preferences", args: [ACTOR, {}], calls: "preferences", with: [ACTOR, null] },
	{ handler: "updatePreferences", args: [ACTOR, { channels: {} }], calls: "updatePreferences", with: [ACTOR, { channels: {} }] },
	{ handler: "updateSchedule", args: [ACTOR, { timeZone: "UTC" }], calls: "updateSchedule", with: [ACTOR, { timeZone: "UTC" }] },
	{ handler: "consent", args: [ACTOR, { granted: true }], calls: "setConsent", with: [ACTOR, { granted: true }], replies: OK },
	{ handler: "leaveTenant", args: [ACTOR, { tenantId: "org-1" }], calls: "leaveTenant", with: [ACTOR, "org-1"], replies: OK },
	{ handler: "devices", args: [ACTOR], calls: "listDevices", with: [ACTOR], answer: [{ id: "device-1" }] },
	{ handler: "registerDevice", args: [ACTOR, { token: "push-token" }], calls: "registerDevice", with: [ACTOR, { token: "push-token" }] },
	{ handler: "removeDevice", args: [ACTOR, { deviceId: "device-1" }], calls: "removeDevice", with: [ACTOR, "device-1"], replies: OK },
	{ handler: "pushOpened", args: [ACTOR, { deliveryId: "delivery-1" }], calls: "pushOpened", with: [ACTOR, "delivery-1"], replies: OK },
]);

describeRoutes(TenantBroadcastsController, "controller", [
	{ handler: "list", args: [MERCHANT, ACTOR, SLUG, QUERY], calls: "list", with: [ACTOR, TENANT, QUERY] },
	{ handler: "allowance", args: [MERCHANT, ACTOR, SLUG], calls: "allowance", with: [ACTOR, MERCHANT.tenantId] },
	{ handler: "customers", args: [MERCHANT, ACTOR, SLUG, QUERY], calls: "customers", with: [ACTOR, MERCHANT.tenantId, QUERY] },
	{ handler: "preview", args: [MERCHANT, ACTOR, SLUG, AUDIENCE], calls: "previewAudience", with: [ACTOR, TENANT, AUDIENCE] },
	{ handler: "get", args: [MERCHANT, ACTOR, { ...SLUG, broadcastId: BROADCAST_ID }], calls: "get", with: [ACTOR, TENANT, BROADCAST_ID] },
	{ handler: "create", args: [MERCHANT, ACTOR, SLUG, DRAFT], calls: "create", with: [ACTOR, TENANT, DRAFT] },
	{ handler: "update", args: [MERCHANT, ACTOR, { ...SLUG, broadcastId: BROADCAST_ID }, DRAFT], calls: "update", with: [ACTOR, TENANT, BROADCAST_ID, DRAFT] },
	{ handler: "schedule", args: [MERCHANT, ACTOR, { ...SLUG, broadcastId: BROADCAST_ID }], calls: "schedule", with: [ACTOR, TENANT, BROADCAST_ID] },
	{ handler: "cancel", args: [MERCHANT, ACTOR, { ...SLUG, broadcastId: BROADCAST_ID }], calls: "cancel", with: [ACTOR, TENANT, BROADCAST_ID] },
]);

describeRoutes(BroadcastsAdminController, "controller", [
	{ handler: "list", args: [ACTOR, QUERY], calls: "list", with: [ACTOR, PLATFORM, QUERY] },
	{ handler: "preview", args: [ACTOR, AUDIENCE], calls: "previewAudience", with: [ACTOR, PLATFORM, AUDIENCE] },
	{ handler: "get", args: [ACTOR, { broadcastId: BROADCAST_ID }], calls: "get", with: [ACTOR, PLATFORM, BROADCAST_ID] },
	{ handler: "create", args: [ACTOR, DRAFT], calls: "create", with: [ACTOR, PLATFORM, DRAFT] },
	{ handler: "update", args: [ACTOR, { broadcastId: BROADCAST_ID }, DRAFT], calls: "update", with: [ACTOR, PLATFORM, BROADCAST_ID, DRAFT] },
	{ handler: "schedule", args: [ACTOR, { broadcastId: BROADCAST_ID }], calls: "schedule", with: [ACTOR, PLATFORM, BROADCAST_ID] },
	{ handler: "approve", args: [ACTOR, { broadcastId: BROADCAST_ID }], calls: "approve", with: [ACTOR, BROADCAST_ID] },
	{ handler: "cancel", args: [ACTOR, { broadcastId: BROADCAST_ID }], calls: "cancel", with: [ACTOR, PLATFORM, BROADCAST_ID] },
]);

describeRoutes(NotificationsAdminController, "controller", [
	{ handler: "deliveries", args: [ACTOR, QUERY], calls: "listDeliveries", with: [ACTOR, QUERY] },
	{ handler: "retry", args: [ACTOR, { deliveryId: "delivery-1" }], calls: "retryDelivery", with: [ACTOR, "delivery-1"] },
	{ handler: "catalog", args: [], calls: "catalog", with: [], answer: [{ key: "reward.claimed" }], synchronous: true },
	{ handler: "preview", args: [{ key: "reward.claimed" }], calls: "preview", with: ["reward.claimed"], synchronous: true },
	{ handler: "sendTest", args: [ACTOR, { typeKey: "reward.claimed" }], calls: "sendTest", with: [ACTOR, "reward.claimed"], replies: OK },
	{ handler: "suppressions", args: [ACTOR, QUERY], calls: "listSuppressions", with: [ACTOR, QUERY] },
	{ handler: "lift", args: [ACTOR, { suppressionId: "s-1" }, { reason: "Bounced by mistake" }], calls: "liftSuppression", with: [ACTOR, "s-1", "Bounced by mistake"] },
	{ handler: "providers", args: [], calls: "providerStatus", with: [], synchronous: true },
]);

describeRoutes(TenantNotificationsController, "controller", [
	{ handler: "deliveries", args: [MERCHANT, ACTOR, SLUG, QUERY], calls: "listTenantDeliveries", with: [ACTOR, MERCHANT.tenantId, QUERY] },
]);

describeRoutes(BroadcastReportController, "controller", [
	{ handler: "report", args: [ACTOR, { broadcastId: BROADCAST_ID }, { reason: "SPAM" }], calls: "report", with: [ACTOR, BROADCAST_ID, { reason: "SPAM" }], replies: OK },
]);

describeRoutes(BroadcastReportsAdminController, "controller", [
	{ handler: "list", args: [ACTOR, QUERY], calls: "listReports", with: [ACTOR, QUERY] },
	{
		handler: "review",
		args: [ACTOR, { reportId: "report-1" }, { decision: "DISMISS" }],
		calls: "reviewReport",
		with: [ACTOR, "report-1", { decision: "DISMISS" }],
		replies: OK,
	},
]);

describeRoutes(NotificationUnsubscribeController, "controller", [
	{ handler: "unsubscribe", args: [ACTOR, { token: "unsubscribe-token" }], calls: "applyUnsubscribe", with: [ACTOR, "unsubscribe-token"] },
	{
		handler: "oneClickUnsubscribe",
		args: [ACTOR, { token: "unsubscribe-token" }, { "List-Unsubscribe": "One-Click" }],
		calls: "applyUnsubscribe",
		with: [ACTOR, "unsubscribe-token"],
	},
]);

/** A signed provider callback as Fastify hands it over: the raw bytes, and header names in any case. */
const RAW_CALLBACK = { rawBody: Buffer.from("MessageSid=SM1"), headers: { "X-Twilio-Signature": "signature" } };
const INBOUND_CALLBACK = { rawBody: RAW_CALLBACK.rawBody, headers: { "x-twilio-signature": "signature" } };
const RECEIVED = { received: true };

describeRoutes(TwilioWebhooksController, "controller", [
	{ handler: "status", args: [ACTOR, RAW_CALLBACK, {}], calls: "receiveTwilioStatus", with: [ACTOR, INBOUND_CALLBACK], replies: RECEIVED },
	{ handler: "inbound", args: [ACTOR, RAW_CALLBACK, {}], calls: "receiveTwilioInbound", with: [ACTOR, INBOUND_CALLBACK], replies: RECEIVED },
]);

describeRoutes(EmailWebhookController, "controller", [
	{
		handler: "receive",
		args: [{ rawBody: undefined, headers: {} }, ACTOR],
		calls: "receiveResend",
		with: [ACTOR, { rawBody: Buffer.alloc(0), headers: {} }],
		replies: RECEIVED,
	},
]);

describeRoutes(EmailPreviewController, "controller", [
	{ handler: "list", args: [], calls: "listTemplates", with: [], synchronous: true },
	{ handler: "detail", args: ["verification"], calls: "preview", with: ["verification"], synchronous: true },
	{ handler: "sendTest", args: [USER_ACTOR, "verification"], calls: "execute", with: [new SendTestEmailCommand(USER_ACTOR, { templateKey: "verification" })] },
]);

describe("EmailPreviewController templates", () => {
	it.each(["no-such-template", "Not A Key"])("answers 404 for %j, a template the registry does not hold", async (key: string) => {
		const mounted = await mountWithRecorder(EmailPreviewController, "controller");

		expect(() => mounted.instance.detail(key)).toThrow(NotFoundException);
		await mounted.close();
	});
});

describe("EmailWebhookController.info", () => {
	it("tells a browser that the webhook takes signed POSTs from Resend", async () => {
		const mounted = await mountWithRecorder(EmailWebhookController, "controller");

		expect(mounted.instance.info()).toMatchObject({ ok: true, method: "POST", path: "/notifications/email-webhook" });
		await mounted.close();
	});
});

/** The callback the stream registers with the in-app signal port. */
const SignalListenerSchema = z.custom<(signal: object) => void>((value) => value instanceof Function);

describe("NotificationsController.stream", () => {
	let mounted: Mounted<NotificationsController>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(NotificationsController, "controller");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it("subscribes the signed-in user to their surface's signals and forwards each one as a frame", async () => {
		mounted.recorder.reset();
		mounted.recorder.answerNow("subscribe", (): void => undefined);
		const frame = firstValueFrom(mounted.instance.stream(USER_ACTOR, { surface: "CUSTOMER" }).pipe(take(1)));

		const [[userId, surface, listener] = []] = mounted.recorder.callsTo("subscribe");
		SignalListenerSchema.parse(listener)({ kind: "created" });

		await expect(frame).resolves.toEqual({ data: { kind: "created" } });
		expect([userId, surface]).toEqual(["user-1", "CUSTOMER"]);
	});

	it("sends a ping frame every keepalive interval, so proxies keep a quiet stream open", async () => {
		vi.useFakeTimers();
		mounted.recorder.reset();
		mounted.recorder.answerNow("subscribe", (): void => undefined);
		const frame = firstValueFrom(mounted.instance.stream(USER_ACTOR, { surface: "CUSTOMER" }).pipe(take(1)));

		await vi.advanceTimersByTimeAsync(NOTIFICATIONS_STREAM_KEEPALIVE_MS);

		await expect(frame).resolves.toEqual({ type: "ping", data: "" });
		vi.useRealTimers();
	});

	it("subscribes no user for a caller that is not a signed-in person", () => {
		mounted.recorder.reset();
		mounted.recorder.answerNow("subscribe", (): void => undefined);
		const subscription = mounted.instance.stream(SYSTEM_ACTOR, { surface: "CUSTOMER" }).subscribe();

		expect(mounted.recorder.callsTo("subscribe").map(([userId]) => userId)).toEqual([""]);
		subscription.unsubscribe();
	});
});
