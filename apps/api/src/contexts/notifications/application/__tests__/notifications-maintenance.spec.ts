import { epochMs, type EmailSendResult, type EpochMs, type InAppNotificationSignal, type JsonObject, type NotificationChannel } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { RecordingRateLimiter } from "../../../../../e2e/support/recording-rate-limiter";
import { systemActor } from "../../../../platform/application/actor-context";
import { findNotificationType } from "../../domain/catalog/notification-catalog";
import type { BaseEmailProps, BaseEmailTemplate, EmailUnsubscribeLinks } from "../../domain/templates/base/base-email-template";
import type { EmailRequestTransactionalPort } from "../ports/email-request.port";
import type { InAppSignalPort } from "../ports/in-app-signal.port";
import type { NotificationQueues } from "../ports/notification-queues.port";
import type { NotificationRecipientProfile, StoredNotification } from "../ports/notification-store.port";
import { NotificationDispatcher } from "../services/notification-dispatcher";
import { NOTIFICATIONS_MAINTENANCE_OPERATION, NotificationsMaintenance, UNFANNED_GRACE_MS } from "../services/notifications-maintenance";
import { InMemoryNotificationStore, type StoredInApp } from "./fakes/in-memory-notification.store";
import { InMemoryEmailLogs, notificationsScope, RecordingNotificationsUnitOfWork } from "./fakes/notifications.fakes";

const NOW = Date.UTC(2026, 10, 1, 9);
const ADA = "0193f2c4-0000-7000-8000-0000000000a1";
const BOB = "0193f2c4-0000-7000-8000-0000000000a2";
const RENDER_CONTEXT = { appName: "Starter", webUrl: "https://web.test", merchantUrl: "https://merchant.test", adminUrl: "https://admin.test" };
const ACTOR = systemActor(NOTIFICATIONS_MAINTENANCE_OPERATION, "cron", null, "notifications maintenance", null);

function profile(userId: string, email: string): NotificationRecipientProfile {
	return {
		userId,
		fullName: "Ada Lovelace",
		email,
		emailVerified: true,
		phone: "+60123456789",
		phoneVerified: true,
		locale: "en",
		isDeleted: false,
		isActive: true,
		surfaces: ["CUSTOMER", "MERCHANT"],
		memberTenantIds: [],
	};
}

function notification(id: string, typeKey: string, payload: JsonObject, extra: Partial<StoredNotification> = {}): StoredNotification {
	return {
		id,
		recipientUserId: ADA,
		contactAddress: null,
		tenantId: null,
		typeKey,
		category: "TRANSACTIONAL",
		payload,
		locale: "en",
		broadcastId: null,
		fannedOutAt: NOW - 1_000,
		notBefore: null,
		createdAt: NOW - 10 * 60_000,
		attachment: null,
		...extra,
	};
}

/** Answers each digest with the next scripted result (then: queued). */
class ScriptedEmails implements EmailRequestTransactionalPort {
	public readonly sent: { readonly key: string; readonly to: string }[] = [];

	public constructor(private readonly answers: EmailSendResult[] = []) {}

	public request<TProps extends BaseEmailProps>(template: BaseEmailTemplate<TProps>): Promise<EmailSendResult> {
		this.sent.push({ key: template.key, to: template.props.to });
		return Promise.resolve(this.answers.shift() ?? { ok: true, id: "email-1", mode: "queued" });
	}
}

class RecordingQueues implements NotificationQueues {
	public readonly jobs: string[] = [];

	public fanOut(notificationId: string): Promise<void> {
		this.jobs.push(`fan-out ${notificationId}`);
		return Promise.resolve();
	}

	public deliver(channel: Extract<NotificationChannel, "PUSH" | "SMS">, deliveryId: string): Promise<void> {
		this.jobs.push(`${channel} ${deliveryId}`);
		return Promise.resolve();
	}
}

class RecordingSignals implements InAppSignalPort {
	public readonly published: { readonly userId: string; readonly signal: InAppNotificationSignal }[] = [];

	public publish(userId: string, signal: InAppNotificationSignal): Promise<void> {
		this.published.push({ userId, signal });
		return Promise.resolve();
	}

	public subscribe(): () => void {
		return (): void => undefined;
	}
}

const UNSUBSCRIBE = {
	forUser: (userId: string): EmailUnsubscribeLinks => ({ pageUrl: `https://web.test/unsubscribe/${userId}`, oneClickUrl: "https://api.test/one-click" }),
	forContactPoint: (address: string): EmailUnsubscribeLinks => ({ pageUrl: `https://web.test/unsubscribe/${address}`, oneClickUrl: "https://api.test/one-click" }),
};

function maintenance(
	store: InMemoryNotificationStore,
	emails: ScriptedEmails = new ScriptedEmails(),
): { readonly maintenance: NotificationsMaintenance; readonly queues: RecordingQueues } {
	const queues = new RecordingQueues();
	const uow = new RecordingNotificationsUnitOfWork(notificationsScope(new InMemoryEmailLogs(), emails, store));
	return { maintenance: new NotificationsMaintenance(uow, { now: (): EpochMs => epochMs(NOW) }, queues, RENDER_CONTEXT, UNSUBSCRIBE), queues };
}

function heldDelivery(
	store: InMemoryNotificationStore,
	id: string,
	notificationId: string,
	channel: NotificationChannel,
	status: "HELD" | "QUEUED",
	userId: string = ADA,
): void {
	store.deliveries.push({
		id,
		notificationId,
		recipientUserId: userId,
		tenantId: null,
		typeKey: "rewards.legacy",
		channel,
		status,
		reason: status === "HELD" ? (channel === "EMAIL" ? "digest" : "quiet-hours") : null,
		heldUntil: NOW - 1,
		maskedDestination: null,
		pushDeviceId: null,
		providerMessageId: null,
		attempts: 0,
		lastError: null,
		reasonNow: null,
	});
}

describe("NotificationsMaintenance.run", () => {
	it("re-queues what a crash left behind and releases deliveries whose quiet hours ended", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		store.notifications.set(
			"lost",
			notification("lost", "rewards.legacy", { title: "t", body: "b", link: null }, { fannedOutAt: null, createdAt: NOW - UNFANNED_GRACE_MS - 1 }),
		);
		heldDelivery(store, "push-held", "lost", "PUSH", "HELD");
		heldDelivery(store, "sms-held", "lost", "SMS", "HELD");
		heldDelivery(store, "push-stuck", "lost", "PUSH", "QUEUED");
		store.stuckQueuedIds.add("push-stuck");
		const { maintenance: housekeeping, queues } = maintenance(store);

		const summary = await housekeeping.run(ACTOR);

		expect(summary).toEqual({ fannedOut: 1, released: 3, digests: 0 });
		expect(queues.jobs).toEqual(["fan-out lost", "PUSH push-held", "SMS sms-held", "PUSH push-stuck"]);
	});

	it("leaves a held delivery another replica released first", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		heldDelivery(store, "push-held", "n-1", "PUSH", "HELD");
		store.transitionDelivery = (): Promise<boolean> => Promise.resolve(false);
		const { maintenance: housekeeping, queues } = maintenance(store);

		expect(await housekeeping.run(ACTOR)).toEqual({ fannedOut: 0, released: 0, digests: 0 });
		expect(queues.jobs).toEqual([]);
	});

	it("sends one digest per person with every due item, linking each item absolutely", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		store.profiles.set(ADA, profile(ADA, "ada@example.test"));
		store.schedules.set(ADA, { quietHoursEnabled: false, quietStartMinute: 0, quietEndMinute: 0, timeZone: "UTC", digestFrequency: "WEEKLY" });
		store.notifications.set("n-1", notification("n-1", "rewards.legacy", { title: "Approved", body: "Your reward is live", link: "/rewards/1" }));
		store.notifications.set("n-2", notification("n-2", "rewards.legacy", { title: "Paused", body: "Your reward is paused", link: "https://example.test/r/2" }));
		store.notifications.set("n-3", notification("n-3", "rewards.legacy", { title: "Note", body: "No link", link: null }));
		heldDelivery(store, "d-1", "n-1", "EMAIL", "HELD");
		heldDelivery(store, "d-2", "n-2", "EMAIL", "HELD");
		heldDelivery(store, "d-3", "n-3", "EMAIL", "HELD");
		const emails = new ScriptedEmails();
		const { maintenance: housekeeping } = maintenance(store, emails);

		expect((await housekeeping.run(ACTOR)).digests).toBe(1);

		expect(emails.sent.map((email) => email.to)).toEqual(["ada@example.test"]);
		expect(store.deliveries.map((row) => row.status)).toEqual(["QUEUED", "QUEUED", "QUEUED"]);
	});

	it("records a digest the provider sent at once as sent, one it refused as suppressed, and skips a person with nothing to show", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		store.profiles.set(ADA, profile(ADA, "ada@example.test"));
		store.profiles.set(BOB, profile(BOB, "bob@example.test"));
		store.profiles.set("carol", profile("carol", "carol@example.test"));
		store.notifications.set("n-1", notification("n-1", "rewards.legacy", { title: "Approved", body: "Live", link: null }));
		store.notifications.set("n-2", notification("n-2", "rewards.legacy", { title: "Paused", body: "Paused", link: null }, { recipientUserId: BOB }));
		store.notifications.set("n-3", notification("n-3", "security.phone-code", { code: "482913" }, { recipientUserId: "carol" }));
		heldDelivery(store, "d-1", "n-1", "EMAIL", "HELD");
		heldDelivery(store, "d-2", "n-2", "EMAIL", "HELD", BOB);
		heldDelivery(store, "d-3", "n-3", "EMAIL", "HELD", "carol");
		const emails = new ScriptedEmails([
			{ ok: true, id: "email-1", mode: "send" },
			{ ok: false, reason: "undeliverable" },
		]);
		const { maintenance: housekeeping } = maintenance(store, emails);

		expect((await housekeeping.run(ACTOR)).digests).toBe(1);

		expect(emails.sent.map((email) => email.to)).toEqual(["ada@example.test", "bob@example.test"]);
		expect(store.deliveries.map((row) => [row.id, row.status])).toEqual([
			["d-1", "SENT"],
			["d-2", "SUPPRESSED"],
			["d-3", "HELD"],
		]);
	});
});

describe("NotificationsMaintenance.retain", () => {
	it("applies retention and revokes the devices of ended sessions", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		store.endedSessionRevocations = 2;

		expect(await maintenance(store).maintenance.retain(ACTOR)).toEqual({ inApp: 0, deliveries: 0, notifications: 0, devices: 2 });
		expect(store.retentionRuns).toEqual([NOW]);
	});
});

function dispatcher(store: InMemoryNotificationStore): { readonly dispatcher: NotificationDispatcher; readonly queues: RecordingQueues; readonly signals: RecordingSignals } {
	const queues = new RecordingQueues();
	const signals = new RecordingSignals();
	const uow = new RecordingNotificationsUnitOfWork(notificationsScope(new InMemoryEmailLogs(), new ScriptedEmails(), store));
	return {
		dispatcher: new NotificationDispatcher(
			uow,
			{
				limiter: new RecordingRateLimiter((): number => NOW),
				clock: { now: (): EpochMs => epochMs(NOW) },
				settings: { pushEnabled: true, smsEnabled: true, smsAllowedCountries: ["60"], smsDailyLimitPerRecipient: 5, smsDailyLimitPerTenant: 50 },
				renderContext: RENDER_CONTEXT,
				unsubscribe: UNSUBSCRIBE,
				findType: findNotificationType,
			},
			queues,
			signals,
		),
		queues,
		signals,
	};
}

function groupedRow(id: string): StoredInApp {
	return {
		id,
		notificationId: "earlier",
		userId: ADA,
		tenantId: null,
		surface: "CUSTOMER",
		typeKey: "rewards.referrer-credited",
		category: "TRANSACTIONAL",
		groupKey: "referrer-credited",
		rendering: { title: "t", body: "b", link: null, icon: null },
		richBody: null,
		senderName: null,
		senderLogoUrl: null,
		attachment: null,
		broadcastId: null,
		groupCount: 1,
		readAt: null,
		createdAt: NOW,
		title: "t",
		body: "b",
	};
}

describe("NotificationDispatcher.fanOut", () => {
	it("fans a notification out, queues its push, and tells each inbox its unread count", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		store.profiles.set(ADA, profile(ADA, "ada@example.test"));
		store.devices.set("device-1", {
			id: "device-1",
			userId: ADA,
			platform: "ANDROID",
			surface: "CUSTOMER",
			tokenCiphertext: "cipher",
			installationIdCiphertext: null,
			deviceLabel: null,
			revokedAt: null,
			revokedReason: null,
		});
		store.notifications.set(
			"n-1",
			notification("n-1", "security.new-sign-in", { device: "Chrome on macOS", location: null, signedInAt: 1 }, { category: "SECURITY", fannedOutAt: null }),
		);
		const { dispatcher: dispatch, queues, signals } = dispatcher(store);

		await dispatch.fanOut("n-1");

		expect(queues.jobs.map((job) => job.startsWith("PUSH "))).toEqual([true]);
		expect(signals.published).toEqual([
			{ userId: ADA, signal: { surface: "CUSTOMER", unread: 1 } },
			{ userId: ADA, signal: { surface: "MERCHANT", unread: 1 } },
		]);
	});

	it("signals an inbox once even when several of its grouped rows changed", async () => {
		const store = new InMemoryNotificationStore((): number => NOW);
		store.profiles.set(ADA, { ...profile(ADA, "ada@example.test"), surfaces: ["CUSTOMER"] });
		store.inApps.push(groupedRow("row-1"), groupedRow("row-2"));
		store.notifications.set(
			"n-2",
			notification(
				"n-2",
				"rewards.referrer-credited",
				{ rewardId: "0193f2c4-0000-7000-8000-000000000001", rewardTitle: "Free latte", claimTtlDays: 14 },
				{ fannedOutAt: null },
			),
		);
		const { dispatcher: dispatch, signals } = dispatcher(store);

		await dispatch.fanOut("n-2");

		expect(signals.published).toEqual([{ userId: ADA, signal: { surface: "CUSTOMER", unread: 2 } }]);
	});
});
