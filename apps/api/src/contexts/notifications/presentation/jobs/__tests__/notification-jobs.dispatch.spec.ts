import { Logger } from "@nestjs/common";
import { QUEUE_NAMES, type EmailSendJob } from "@workspace/shared";
import { UnrecoverableError } from "bullmq";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../../platform/application/actor-context";
import { DeliverEmailCommand } from "../../../application/commands/deliver-email/deliver-email.command";
import { EmailDeliveryAbandonedError, EmailLogMissingError } from "../../../application/commands/deliver-email/deliver-email.errors";
import { DeliverNotificationCommand } from "../../../application/commands/deliver-notification/deliver-notification.command";
import { FanOutNotificationCommand } from "../../../application/commands/fan-out-notification/fan-out-notification.command";
import { RunNotificationsMaintenanceCommand } from "../../../application/commands/run-notifications-maintenance/run-notifications-maintenance.command";
import { SendBroadcastCommand } from "../../../application/commands/send-broadcast/send-broadcast.command";
import { StartDueBroadcastsCommand } from "../../../application/commands/start-due-broadcasts/start-due-broadcasts.command";
import { QUEUE_EMAIL_SEND_OPERATION } from "../../../application/ports/notifications.tokens";
import { BROADCASTS_SEND_OPERATION } from "../../../application/services/broadcast-service";
import { NOTIFICATIONS_DELIVER_OPERATION } from "../../../application/services/channel-delivery";
import { NOTIFICATIONS_FAN_OUT_OPERATION } from "../../../application/services/notification-dispatcher";
import { NOTIFICATIONS_MAINTENANCE_OPERATION } from "../../../application/services/notifications-maintenance";
import { BroadcastSchedulerCron, BroadcastSendProcessor } from "../broadcast.jobs";
import { EmailSendProcessor } from "../email-send.processor";
import { NotificationFanOutProcessor, NotificationPushProcessor, NotificationSmsProcessor } from "../notification-queue.processors";
import { NotificationsMaintenanceCron } from "../notifications-maintenance.cron";

const BROADCAST_ID = "0199d0c0-0000-7000-8000-0000000000b1";
const NOTIFICATION_ID = "0199d0c0-0000-7000-8000-0000000000c1";
const DELIVERY_ID = "0199d0c0-0000-7000-8000-0000000000d1";
const EMAIL_LOG_ID = "0199d0c0-0000-7000-8000-0000000000e1";
/** Attempts a queued email job is given (the `emailSend` preset's retries). */
const EMAIL_ATTEMPTS = 5;
/** How many due broadcasts the scheduler started on one tick. */
const STARTED_BROADCASTS = 2;

const EMAIL_JOB: EmailSendJob = { emailLogId: EMAIL_LOG_ID, templateKey: "verification", props: { code: "123456" } };

afterEach(() => {
	vi.restoreAllMocks();
});

describeRoutes(BroadcastSendProcessor, "provider", [
	{
		handler: "process",
		args: [{ data: { broadcastId: BROADCAST_ID } }],
		calls: "dispatch",
		with: [
			new SendBroadcastCommand(systemActor(BROADCASTS_SEND_OPERATION, "job", null, "Send one broadcast", null), { broadcastId: BROADCAST_ID }),
			{ kind: "job", name: QUEUE_NAMES.broadcastsSend },
		],
		replies: undefined,
	},
]);

const START_DUE = new StartDueBroadcastsCommand(systemActor(BROADCASTS_SEND_OPERATION, "cron", null, "Start due broadcasts", null));
const SCHEDULER_TRIGGER = { kind: "cron", name: "BroadcastSchedulerCron.everyMinute" };

describeRoutes(BroadcastSchedulerCron, "provider", [
	{ handler: "everyMinute", args: [], calls: "dispatch", with: [START_DUE, SCHEDULER_TRIGGER], answer: STARTED_BROADCASTS, replies: undefined },
	{ handler: "everyMinute", args: [], calls: "dispatch", with: [START_DUE, SCHEDULER_TRIGGER], answer: 0, replies: undefined },
]);

describeRoutes(NotificationFanOutProcessor, "provider", [
	{
		handler: "process",
		args: [{ data: { notificationId: NOTIFICATION_ID } }],
		calls: "dispatch",
		with: [
			new FanOutNotificationCommand(systemActor(NOTIFICATIONS_FAN_OUT_OPERATION, "job", null, "Fan out one notification", null), { notificationId: NOTIFICATION_ID }),
			{ kind: "job", name: QUEUE_NAMES.notificationsFanOut },
		],
		replies: undefined,
	},
]);

describeRoutes(NotificationPushProcessor, "provider", [
	{
		handler: "process",
		args: [{ data: { deliveryId: DELIVERY_ID } }],
		calls: "dispatch",
		with: [
			new DeliverNotificationCommand(systemActor(NOTIFICATIONS_DELIVER_OPERATION, "job", null, "Send one push", null), { channel: "PUSH", deliveryId: DELIVERY_ID }),
			{ kind: "job", name: QUEUE_NAMES.notificationsPush },
		],
		replies: undefined,
	},
]);

describeRoutes(NotificationSmsProcessor, "provider", [
	{
		handler: "process",
		args: [{ data: { deliveryId: DELIVERY_ID } }],
		calls: "dispatch",
		with: [
			new DeliverNotificationCommand(systemActor(NOTIFICATIONS_DELIVER_OPERATION, "job", null, "Send one SMS", null), { channel: "SMS", deliveryId: DELIVERY_ID }),
			{ kind: "job", name: QUEUE_NAMES.notificationsSms },
		],
		replies: undefined,
	},
]);

describeRoutes(NotificationsMaintenanceCron, "provider", [
	{
		handler: "everyMinute",
		args: [],
		calls: "dispatch",
		with: [
			new RunNotificationsMaintenanceCommand(systemActor(NOTIFICATIONS_MAINTENANCE_OPERATION, "cron", null, "Notifications: sweep, release held deliveries, digests", null), {
				run: "minute",
			}),
			{ kind: "cron", name: "NotificationsMaintenanceCron.everyMinute" },
		],
		replies: undefined,
	},
	{
		handler: "daily",
		args: [],
		calls: "dispatch",
		with: [
			new RunNotificationsMaintenanceCommand(systemActor(NOTIFICATIONS_MAINTENANCE_OPERATION, "cron", null, "Notifications: retention and ended-session devices", null), {
				run: "daily",
			}),
			{ kind: "cron", name: "NotificationsMaintenanceCron.daily" },
		],
		replies: undefined,
	},
]);

/** The command one execution of an email job dispatches. */
function deliverEmail(attemptNumber: number, maxAttempts: number): DeliverEmailCommand {
	return new DeliverEmailCommand(systemActor(QUEUE_EMAIL_SEND_OPERATION, "job", null, "Deliver one queued email", null), { ...EMAIL_JOB, attemptNumber, maxAttempts });
}

describeRoutes(EmailSendProcessor, "provider", [
	{
		handler: "process",
		args: [{ id: EMAIL_LOG_ID, data: EMAIL_JOB, attemptsMade: 1, opts: { attempts: EMAIL_ATTEMPTS } }],
		calls: "dispatch",
		with: [deliverEmail(2, EMAIL_ATTEMPTS), { kind: "job", name: QUEUE_NAMES.emailSend }],
	},
	{
		handler: "process",
		args: [{ id: EMAIL_LOG_ID, data: EMAIL_JOB, attemptsMade: 0, opts: {} }],
		calls: "dispatch",
		with: [deliverEmail(1, 1), { kind: "job", name: QUEUE_NAMES.emailSend }],
	},
]);

describe("EmailSendProcessor when delivery fails", () => {
	let mounted: Mounted<EmailSendProcessor>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(EmailSendProcessor, "provider");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it.each([new EmailLogMissingError(EMAIL_LOG_ID), new EmailDeliveryAbandonedError("the provider refused the address")])(
		"stops BullMQ retrying when retrying cannot help (%s)",
		async (failure: Error) => {
			vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
			mounted.recorder.reset();
			mounted.recorder.rejectWith("dispatch", failure);

			await expect(mounted.instance.process({ data: EMAIL_JOB, attemptsMade: 0, opts: {} })).rejects.toBeInstanceOf(UnrecoverableError);
		},
	);

	it("lets BullMQ retry any other failure, logging the attempt by job id", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		mounted.recorder.reset();
		mounted.recorder.rejectWith("dispatch", new Error("provider timeout"));

		await expect(mounted.instance.process({ id: "job-7", data: EMAIL_JOB, attemptsMade: 2, opts: { attempts: EMAIL_ATTEMPTS } })).rejects.toThrow("provider timeout");
		expect(warn).toHaveBeenCalledWith("Email job job-7 attempt 3 failed");
	});
});
