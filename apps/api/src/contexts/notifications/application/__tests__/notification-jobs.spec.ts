import { epochMs, type AuthorizationRequest, type EmailLogUpdatedEvent, type FileUploadRequest } from "@workspace/shared";
import { Observable } from "rxjs";
import { describe, expect, it } from "vitest";

import { systemActor } from "../../../../platform/application/actor-context";
import { AuthorizationError } from "../../../../platform/application/errors/app-error";
import type { FileAccessSubject, FileActor, FileReferenceSubject } from "../../../files/public-api";
import { EmailAttemptFinalized, EmailDeliveryStatusChanged } from "../../domain/events/email-log-updated.event";
import { EmailRequested } from "../../domain/events/email-requested.event";
import { NotificationRequested } from "../../domain/events/notification-requested.event";
import { DeliverNotificationCommand } from "../commands/deliver-notification/deliver-notification.command";
import { FanOutNotificationCommand } from "../commands/fan-out-notification/fan-out-notification.command";
import {
	DeliverNotificationHandler,
	FanOutNotificationHandler,
	RunNotificationsMaintenanceHandler,
	SendBroadcastHandler,
	StartDueBroadcastsHandler,
} from "../commands/notification-command.handlers";
import { RunNotificationsMaintenanceCommand } from "../commands/run-notifications-maintenance/run-notifications-maintenance.command";
import { SendBroadcastCommand } from "../commands/send-broadcast/send-broadcast.command";
import { StartDueBroadcastsCommand } from "../commands/start-due-broadcasts/start-due-broadcasts.command";
import { FanOutOnNotificationRequested } from "../event-handlers/after-commit/fan-out-on-notification-requested.event-handler";
import { HandOffRequestedEmailOnEmailRequested } from "../event-handlers/after-commit/hand-off-requested-email.event-handler";
import { SignalEmailLogChanged } from "../event-handlers/after-commit/signal-email-log-changed.event-handler";
import { PUSH_SENDER, SMS_SENDER } from "../ports/channel-senders.port";
import type { EmailLogSignalPort } from "../ports/email-log-signal.port";
import { NOTIFICATION_QUEUES, type NotificationQueues } from "../ports/notification-queues.port";
import { PUSH_TOKEN_CIPHER } from "../ports/push-token-cipher.port";
import { BroadcastImageInUseGuard } from "../services/broadcast-image-in-use.guard";
import { NOTIFICATIONS_MAINTENANCE_OPERATION, type MaintenanceSummary } from "../services/notifications-maintenance";
import { PlatformBroadcastImageFileAccessRule } from "../services/platform-broadcast-image-file-access.rule";

const NOW = epochMs(Date.UTC(2026, 10, 1, 9));
const ACTOR = systemActor(NOTIFICATIONS_MAINTENANCE_OPERATION, "job", null, "notifications job", null);
const NOTIFICATION_ID = "0193f2c4-0000-7000-8000-0000000000b1";

/** Appends `entry` to `log` and resolves: a stand-in service that only records it was called. */
function logged<T>(log: T[], entry: T): Promise<void> {
	log.push(entry);
	return Promise.resolve();
}

/** Records each job it is handed; `failing` rejects every hand-off. */
class RecordingQueues implements NotificationQueues {
	public readonly jobs: string[] = [];

	public constructor(private readonly failing = false) {}

	public fanOut(notificationId: string): Promise<void> {
		this.jobs.push(`fan-out ${notificationId}`);
		return this.failing ? Promise.reject(new Error("redis unreachable")) : Promise.resolve();
	}

	public deliver(channel: "PUSH" | "SMS", deliveryId: string): Promise<void> {
		this.jobs.push(`${channel} ${deliveryId}`);
		return Promise.resolve();
	}
}

describe("notification job handlers", () => {
	it("hand each job to its service", async () => {
		const calls: string[] = [];
		const summary: MaintenanceSummary = { fannedOut: 1, released: 2, digests: 3 };

		await new FanOutNotificationHandler({ fanOut: (id: string): Promise<void> => logged(calls, `fan-out ${id}`) }).execute(
			new FanOutNotificationCommand(ACTOR, { notificationId: NOTIFICATION_ID }),
		);
		await new DeliverNotificationHandler({ deliver: (channel, id): Promise<void> => logged(calls, `${channel} ${id}`) }).execute(
			new DeliverNotificationCommand(ACTOR, { channel: "SMS", deliveryId: "delivery-1" }),
		);
		await new SendBroadcastHandler({ send: (_actor, id): Promise<void> => logged(calls, `broadcast ${id}`) }).execute(
			new SendBroadcastCommand(ACTOR, { broadcastId: "broadcast-1" }),
		);
		const started = await new StartDueBroadcastsHandler({ startDue: (): Promise<number> => Promise.resolve(4) }).execute(new StartDueBroadcastsCommand(ACTOR));

		expect(calls).toEqual([`fan-out ${NOTIFICATION_ID}`, "SMS delivery-1", "broadcast broadcast-1"]);
		expect(started).toBe(4);

		const maintenance = new RunNotificationsMaintenanceHandler({
			run: (): Promise<MaintenanceSummary> => Promise.resolve(summary),
			retain: (): Promise<{ readonly inApp: number; readonly deliveries: number; readonly notifications: number; readonly devices: number }> =>
				Promise.resolve({ inApp: 1, deliveries: 2, notifications: 3, devices: 4 }),
		});
		expect(await maintenance.execute(new RunNotificationsMaintenanceCommand(ACTOR, { run: "minute" }))).toBe(JSON.stringify(summary));
		expect(await maintenance.execute(new RunNotificationsMaintenanceCommand(ACTOR, { run: "daily" }))).toBe('{"inApp":1,"deliveries":2,"notifications":3,"devices":4}');
	});
});

describe("notification after-commit handlers", () => {
	it("hand a committed notification to its fan-out, and only log a failed hand-off", async () => {
		const queues = new RecordingQueues();
		await new FanOutOnNotificationRequested(queues).handle(new NotificationRequested(NOW, NOTIFICATION_ID));
		expect(queues.jobs).toEqual([`fan-out ${NOTIFICATION_ID}`]);

		await expect(new FanOutOnNotificationRequested(new RecordingQueues(true)).handle(new NotificationRequested(NOW, NOTIFICATION_ID))).resolves.toBeUndefined();
	});

	it("relay a committed email request at once, and only log a failed relay", async () => {
		const relayed: string[] = [];
		await new HandOffRequestedEmailOnEmailRequested({ relayNow: (id: string): Promise<void> => logged(relayed, id) }).handle(
			new EmailRequested(NOW, "email-log-1", "outbox-1"),
		);
		expect(relayed).toEqual(["outbox-1"]);

		await expect(
			new HandOffRequestedEmailOnEmailRequested({ relayNow: (): Promise<void> => Promise.reject(new Error("queue down")) }).handle(
				new EmailRequested(NOW, "email-log-1", "outbox-1"),
			),
		).resolves.toBeUndefined();
	});

	it("signal the admin stream with an attempt's payload, and with none for a webhook status flip", () => {
		const emitted: (EmailLogUpdatedEvent | undefined)[] = [];
		const signal: EmailLogSignalPort = {
			emitUpdated: (event?: EmailLogUpdatedEvent): void => {
				emitted.push(event);
			},
			observeUpdates: (): Observable<EmailLogUpdatedEvent | null> => new Observable<EmailLogUpdatedEvent | null>(),
		};
		const attempt: EmailLogUpdatedEvent = { templateKey: "admin-alert", status: "sent", resendId: "resend-1", error: null, durationMs: 120 };
		const handler = new SignalEmailLogChanged(signal);

		handler.handle(new EmailAttemptFinalized(NOW, "email-log-1", attempt));
		handler.handle(new EmailDeliveryStatusChanged(NOW, "email-log-1"));

		expect(emitted).toEqual([attempt, undefined]);
	});
});

describe("broadcast picture files", () => {
	const ACTOR_FILE: FileActor = { userId: "user-1", isSuperAdmin: false };
	const UPLOAD: FileUploadRequest = {
		category: "PLATFORM_BROADCAST_IMAGE",
		fileName: "p.png",
		mimeType: "image/png",
		sizeBytes: 10,
		checksumSha256: "a".repeat(64),
		userId: "user-1",
	};
	const PICTURE: FileAccessSubject = { id: "file-1", category: "PLATFORM_BROADCAST_IMAGE", uploadedById: "user-1", tenantId: null, productId: null };

	it("lets a person upload their own platform broadcast picture with CREATE:BROADCAST, and only its uploader act on it", async () => {
		const requests: AuthorizationRequest[] = [];
		const rule = new PlatformBroadcastImageFileAccessRule({ authorize: (request: AuthorizationRequest): Promise<void> => logged(requests, request) });

		await rule.assertCanUpload(ACTOR_FILE, UPLOAD);
		expect(requests).toEqual([{ subject: { userId: "user-1", isSuperAdmin: false }, action: "CREATE", resource: "BROADCAST" }]);
		await expect(rule.assertCanAct(ACTOR_FILE, PICTURE, "read")).resolves.toBeUndefined();
		await expect(rule.assertCanAct({ userId: "user-2", isSuperAdmin: false }, PICTURE, "delete")).rejects.toMatchObject({ code: "FILE_DELETE_FORBIDDEN" });
	});

	it("refuses an upload for someone else before asking the kernel, and passes the kernel's denial on", async () => {
		const requests: AuthorizationRequest[] = [];
		const allowing = new PlatformBroadcastImageFileAccessRule({ authorize: (request: AuthorizationRequest): Promise<void> => logged(requests, request) });
		await expect(allowing.assertCanUpload(ACTOR_FILE, { ...UPLOAD, userId: "user-2" })).rejects.toMatchObject({ code: "FILE_UPLOAD_FORBIDDEN" });
		expect(requests).toEqual([]);

		const denying = new PlatformBroadcastImageFileAccessRule({
			authorize: (): Promise<void> => Promise.reject(new AuthorizationError({ code: "PERMISSION_DENIED", message: "denied" })),
		});
		await expect(denying.assertCanUpload(ACTOR_FILE, UPLOAD)).rejects.toMatchObject({ code: "PERMISSION_DENIED" });
	});

	it("refuses to delete a picture a broadcast still shows", async () => {
		const guard = new BroadcastImageInUseGuard();
		const subject: FileReferenceSubject = { fileId: "file-1", category: "PLATFORM_BROADCAST_IMAGE", tenantId: null };

		expect(await guard.blockDelete(subject, { broadcastImageUses: { countLiveUses: (): Promise<number> => Promise.resolve(2) } })).toBe("BROADCAST_IMAGE");
		expect(await guard.blockDelete(subject, { broadcastImageUses: { countLiveUses: (): Promise<number> => Promise.resolve(0) } })).toBeNull();
	});
});

describe("notification port tokens", () => {
	it("are distinct injection tokens named after their ports", () => {
		const tokens = [NOTIFICATION_QUEUES, PUSH_SENDER, SMS_SENDER, PUSH_TOKEN_CIPHER];

		expect(tokens.map((token) => token.description)).toEqual(["NOTIFICATION_QUEUES", "PUSH_SENDER", "SMS_SENDER", "PUSH_TOKEN_CIPHER"]);
	});
});
