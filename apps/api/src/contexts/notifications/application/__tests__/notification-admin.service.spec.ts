import {
	epochMs,
	NotificationDeliveryListQuerySchema,
	NotificationSuppressionListQuerySchema,
	type EmailRenderContext,
	type EpochMs,
	type NotificationChannel,
	type NotificationDeliveryEntry,
	type NotificationDeliveryListQuery,
	type NotificationSuppressionEntry,
	type PaginatedServiceResult,
} from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { AuthorizationError, NotFoundError, ValidationError } from "../../../../platform/application/errors/app-error";
import type { MerchantAccessGrant, MerchantAccessPort, MerchantAccessRequest } from "../../../../platform/application/ports/authorization.port";
import { NOTIFICATION_CATALOG } from "../../domain/catalog/notification-catalog";
import { TEST_NOTIFICATION } from "../../domain/catalog/types/platform.types";
import type { ChannelSendResult, PushSender, SmsSender } from "../ports/channel-senders.port";
import type { NotificationQueues } from "../ports/notification-queues.port";
import { NotificationAdminService, NOTIFICATIONS_SUPPRESSIONS_OPERATION, type ProviderDescription } from "../services/notification-admin.service";
import { InMemoryNotificationAccountStore } from "./fakes/in-memory-notification-account.store";
import { InMemoryEmailLogs, notificationsScope, RecordingNotificationsUnitOfWork, RecordingNotify } from "./fakes/notifications.fakes";
import { BARE_NOTIFICATION, CATALOG_WITH_TEST_TYPES, PLAIN_EMAIL_NOTIFICATION, SECRET_PUSH_NOTIFICATION } from "./fakes/test-notification-types";

const NOW = Date.UTC(2026, 10, 1, 9);
const STAFF = "0193f2c4-0000-7000-8000-0000000000e1";
const TENANT = "0193f2c4-0000-7000-8000-0000000000f1";
const EMAIL_CONTEXT: EmailRenderContext = { appName: "Starter", appUrl: "https://app.test", supportEmail: "support@example.test" };

function entry(id: string, channel: NotificationChannel): NotificationDeliveryEntry {
	return {
		id,
		notificationId: "0193f2c4-0000-7000-8000-0000000000b1",
		typeKey: "security.new-sign-in",
		channel,
		status: "QUEUED",
		reason: null,
		tenantId: null,
		recipientUserId: STAFF,
		maskedDestination: null,
		attempts: 1,
		providerMessageId: null,
		lastError: null,
		heldUntil: null,
		sentAt: null,
		deliveredAt: null,
		openedAt: null,
		createdAt: epochMs(NOW),
		updatedAt: epochMs(NOW),
		isDeleted: false,
		deletedAt: null,
	};
}

const SUPPRESSION: NotificationSuppressionEntry = {
	id: "0193f2c4-0000-7000-8000-0000000000a9",
	channel: "SMS",
	maskedDestination: "+60•••6789",
	cause: "SMS_STOP",
	liftedAt: epochMs(NOW),
	liftReason: "The person asked to hear again",
	createdAt: epochMs(NOW),
	updatedAt: epochMs(NOW),
	isDeleted: false,
	deletedAt: null,
};

/** The account store, answering retries and lifts for the rows a test names and recording provider updates. */
class AdminAccountStore extends InMemoryNotificationAccountStore {
	public readonly retryable = new Map<string, NotificationDeliveryEntry>();
	public readonly listedFor: (string | null)[] = [];
	public readonly lifted: string[] = [];
	public readonly providerUpdates: string[] = [];

	public override listDeliveries(query: NotificationDeliveryListQuery, tenantId?: string | null): Promise<PaginatedServiceResult<NotificationDeliveryEntry>> {
		this.listedFor.push(tenantId ?? null);
		return super.listDeliveries(query);
	}

	public override retryDelivery(deliveryId?: string): Promise<NotificationDeliveryEntry | null> {
		return Promise.resolve(this.retryable.get(deliveryId ?? "") ?? null);
	}

	public override liftSuppression(suppressionId?: string, _reason?: string, actorId?: string): Promise<NotificationSuppressionEntry | null> {
		this.lifted.push(`${String(suppressionId)} by ${String(actorId)}`);
		return Promise.resolve(suppressionId === SUPPRESSION.id ? SUPPRESSION : null);
	}

	public override applyProviderStatus(providerMessageId?: string, status?: string, error?: string | null): Promise<void> {
		this.providerUpdates.push(`${String(providerMessageId)} ${String(status)} ${String(error)}`);
		return Promise.resolve();
	}
}

class RecordingQueues implements NotificationQueues {
	public readonly delivered: string[] = [];

	public fanOut(): Promise<void> {
		return Promise.resolve();
	}

	public deliver(channel: "PUSH" | "SMS", deliveryId: string): Promise<void> {
		this.delivered.push(`${channel} ${deliveryId}`);
		return Promise.resolve();
	}
}

class RecordingMerchantAccess implements MerchantAccessPort {
	public readonly checked: MerchantAccessRequest[] = [];

	public assertCapability(_actor: ActorContext, request: MerchantAccessRequest): Promise<MerchantAccessGrant> {
		this.checked.push(request);
		return Promise.resolve({ tenantId: request.tenantId, locationScope: "ALL_LOCATIONS", locationIds: [] });
	}
}

function sender(provider: string, live: boolean): PushSender & SmsSender {
	return {
		provider,
		live,
		send: (): Promise<ChannelSendResult> => Promise.resolve({ kind: "disabled" }),
		sendSilentSync: (): Promise<ChannelSendResult> => Promise.resolve({ kind: "disabled" }),
	};
}

const PROVIDERS: ProviderDescription = {
	emailProvider: "resend",
	emailLive: true,
	push: sender("native", true),
	sms: sender("twilio", true),
	fcmConfigured: true,
	apnsConfigured: false,
};

function staff(): ActorContext {
	return {
		kind: "user",
		userId: STAFF,
		sessionId: "session-1",
		tenantId: null,
		isSuperAdmin: true,
		accessScope: "tenant",
		impersonatorUserId: null,
		request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
	};
}

interface Fixture {
	readonly admin: NotificationAdminService;
	readonly store: AdminAccountStore;
	readonly queues: RecordingQueues;
	readonly notify: RecordingNotify;
	readonly access: RecordingMerchantAccess;
}

function fixture(providers: ProviderDescription = PROVIDERS): Fixture {
	const store = new AdminAccountStore();
	const queues = new RecordingQueues();
	const notify = new RecordingNotify();
	const access = new RecordingMerchantAccess();
	const uow = new RecordingNotificationsUnitOfWork(notificationsScope(new InMemoryEmailLogs(), undefined, undefined, store, undefined, notify));
	const admin = new NotificationAdminService(
		uow,
		{ now: (): EpochMs => epochMs(NOW) },
		queues,
		{ appName: "Starter", webUrl: "https://web.test", merchantUrl: "https://merchant.test", adminUrl: "https://admin.test" },
		EMAIL_CONTEXT,
		providers,
		access,
		CATALOG_WITH_TEST_TYPES,
	);
	return { admin, store, queues, notify, access };
}

describe("NotificationAdminService delivery log", () => {
	it("lists every tenant's deliveries for staff, and one tenant's after its capability check", async () => {
		const { admin, store, access } = fixture();
		const query = NotificationDeliveryListQuerySchema.parse({});

		await admin.listDeliveries(staff(), query);
		await admin.listTenantDeliveries(staff(), TENANT, query);

		expect(store.listedFor).toEqual([null, TENANT]);
		expect(access.checked).toEqual([{ tenantId: TENANT, capability: "merchant:view_notifications" }]);
	});

	it("retries a failed push or SMS through its queue, an email in place, and refuses anything else", async () => {
		const { admin, store, queues } = fixture();
		store.retryable.set("push-1", entry("0193f2c4-0000-7000-8000-0000000000c1", "PUSH"));
		store.retryable.set("sms-1", entry("0193f2c4-0000-7000-8000-0000000000c2", "SMS"));
		store.retryable.set("email-1", entry("0193f2c4-0000-7000-8000-0000000000c3", "EMAIL"));

		await admin.retryDelivery(staff(), "push-1");
		await admin.retryDelivery(staff(), "sms-1");
		expect((await admin.retryDelivery(staff(), "email-1")).channel).toBe("EMAIL");

		expect(queues.delivered).toEqual(["PUSH 0193f2c4-0000-7000-8000-0000000000c1", "SMS 0193f2c4-0000-7000-8000-0000000000c2"]);
		await expect(admin.retryDelivery(staff(), "sent-1")).rejects.toBeInstanceOf(ValidationError);
	});
});

describe("NotificationAdminService catalog", () => {
	it("summarizes every type with the channels that cannot be turned off and whether it groups", () => {
		const summaries = fixture().admin.catalog();

		expect(summaries).toHaveLength(CATALOG_WITH_TEST_TYPES.length);
		expect(summaries.find((summary) => summary.key === SECRET_PUSH_NOTIFICATION.key)).toMatchObject({ groups: true, sensitive: true, mandatoryChannels: [] });
		expect(summaries.find((summary) => summary.key === "security.new-sign-in")).toMatchObject({ groups: false, mandatoryChannels: ["IN_APP", "EMAIL"] });
	});

	it("previews every catalog type's every channel with its sample payload, and nothing a type does not render", () => {
		const { admin } = fixture();

		expect(admin.preview(BARE_NOTIFICATION.key)).toEqual({ key: BARE_NOTIFICATION.key, inApp: null, email: null, push: null, sms: null });
		for (const type of NOTIFICATION_CATALOG) {
			const preview = admin.preview(type.key);
			expect(preview.key).toBe(type.key);
			expect(preview.inApp === null).toBe(!type.channels.includes("IN_APP"));
			expect(preview.sms === null).toBe(!type.channels.includes("SMS"));
		}
	});

	it("never previews a sensitive push's content, shows an email without a button, and counts SMS segments", () => {
		const { admin } = fixture();

		expect(admin.preview(SECRET_PUSH_NOTIFICATION.key).push).toEqual({ title: "Starter", body: "You have a new security message." });
		expect(admin.preview(PLAIN_EMAIL_NOTIFICATION.key).email?.text).toContain("hello");
		expect(admin.preview("security.phone-code").sms?.segments).toBe(1);
		expect(admin.preview("security.new-sign-in").push?.title).toBe("New sign-in");
		expect(() => admin.preview("test.retired")).toThrow(NotFoundError);
	});
});

describe("NotificationAdminService test sends", () => {
	it("sends the test notification to the staff member themselves", async () => {
		const { admin, notify } = fixture();

		await admin.sendTest(staff(), TEST_NOTIFICATION.key);

		expect(notify.requests.map((request) => [request.typeKey, request.recipientUserId, request.dedupeKey])).toEqual([
			[TEST_NOTIFICATION.key, STAFF, `test:${STAFF}:${String(NOW)}`],
		]);
	});

	it("refuses a caller who is not a signed-in person, and any other type", async () => {
		const { admin } = fixture();

		await expect(admin.sendTest(systemActor(NOTIFICATIONS_SUPPRESSIONS_OPERATION, "cli", null, "test", null), TEST_NOTIFICATION.key)).rejects.toBeInstanceOf(
			AuthorizationError,
		);
		await expect(admin.sendTest(staff(), "security.new-sign-in")).rejects.toBeInstanceOf(ValidationError);
	});
});

describe("NotificationAdminService suppressions and providers", () => {
	it("lists suppressions and lifts one in the name of the staff member, or of the system", async () => {
		const { admin, store } = fixture();

		expect((await admin.listSuppressions(staff(), NotificationSuppressionListQuerySchema.parse({}))).items).toEqual([]);
		expect(await admin.liftSuppression(staff(), SUPPRESSION.id, "The person asked to hear again")).toEqual(SUPPRESSION);
		await admin.liftSuppression(systemActor(NOTIFICATIONS_SUPPRESSIONS_OPERATION, "cli", null, "lift", null), SUPPRESSION.id, "Cleared by the support script");

		expect(store.lifted).toEqual([`${SUPPRESSION.id} by ${STAFF}`, `${SUPPRESSION.id} by system`]);
		await expect(admin.liftSuppression(staff(), "missing", "The person asked to hear again")).rejects.toBeInstanceOf(NotFoundError);
	});

	it("describes each channel's provider", () => {
		const live = fixture()
			.admin.providerStatus()
			.providers.map((provider) => [provider.channel, provider.configured, provider.live, provider.detail]);
		expect(live).toEqual([
			["IN_APP", true, true, "Inbox rows and live updates over Server-Sent Events"],
			["EMAIL", true, true, "Delivers for real"],
			["PUSH", true, true, "FCM configured · APNs missing"],
			["SMS", true, true, "Twilio Messaging Service"],
		]);

		const local = fixture({
			...PROVIDERS,
			emailProvider: "mailpit",
			emailLive: false,
			push: sender("mailpit", false),
			sms: sender("mailpit", false),
			fcmConfigured: false,
			apnsConfigured: true,
		})
			.admin.providerStatus()
			.providers.map((provider) => provider.detail);
		expect(local).toEqual([
			"Inbox rows and live updates over Server-Sent Events",
			"Local inbox (Mailpit)",
			"Local sink: <device>@push.localhost in Mailpit",
			"Local sink: <number>@sms.localhost in Mailpit",
		]);

		const off = fixture({ ...PROVIDERS, push: sender("none", false), sms: sender("none", false) })
			.admin.providerStatus()
			.providers.filter((provider) => provider.channel === "PUSH" || provider.channel === "SMS")
			.map((provider) => [provider.configured, provider.detail]);
		expect(off).toEqual([
			[false, "Off: deliveries are recorded SUPPRESSED (provider-disabled)"],
			[false, "Off: deliveries are recorded SUPPRESSED (provider-disabled)"],
		]);

		const nativePush = fixture({ ...PROVIDERS, fcmConfigured: false, apnsConfigured: true })
			.admin.providerStatus()
			.providers.find((provider) => provider.channel === "PUSH");
		expect(nativePush?.detail).toBe("FCM missing · APNs configured");
	});

	it("applies Twilio's delivered and failed statuses, and ignores the rest", async () => {
		const { admin, store } = fixture();
		const actor = systemActor(NOTIFICATIONS_SUPPRESSIONS_OPERATION, "job", null, "twilio", null);

		await admin.applyTwilioStatus(actor, { messageSid: "SM1", status: "delivered", errorCode: null });
		await admin.applyTwilioStatus(actor, { messageSid: "SM2", status: "failed", errorCode: "30003" });
		await admin.applyTwilioStatus(actor, { messageSid: "SM3", status: "undelivered", errorCode: null });
		await admin.applyTwilioStatus(actor, { messageSid: "SM4", status: "sent", errorCode: null });
		await admin.applyTwilioStop(actor, "hash-1", "+60•••6789");

		expect(store.providerUpdates).toEqual(["SM1 DELIVERED null", "SM2 FAILED Twilio 30003", "SM3 FAILED null"]);
		expect(store.suppressions).toEqual([{ channel: "SMS", destinationHash: "hash-1", cause: "SMS_STOP" }]);
	});
});
