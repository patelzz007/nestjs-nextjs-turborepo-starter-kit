import {
	epochMs,
	type EmailSendResult,
	type EpochMs,
	type JsonObject,
	type NotificationAttachment,
	type NotificationCategory,
	type NotificationChannel,
	type TenantLifecycleState,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingRateLimiter } from "../../../../../e2e/support/recording-rate-limiter";
import { PHONE_CODE_NOTIFICATION } from "../../domain/catalog/types/security.types";
import { BROADCAST_MESSAGE_NOTIFICATION } from "../../domain/catalog/types/platform.types";
import { destinationHash } from "../../domain/policies/mask-destination";
import type { StoredPreference } from "../../domain/policies/notification-rules";
import type { BaseEmailProps, BaseEmailTemplate, EmailUnsubscribeLinks } from "../../domain/templates/base/base-email-template";
import type { EmailRequestTransactionalPort } from "../ports/email-request.port";
import type { NotificationRecipientProfile, StoredNotification, StoredSchedule, TenantStanding } from "../ports/notification-store.port";
import { type FanOutResult, type FanOutSettings, NotificationFanOut, SMS_RECIPIENT_DAILY_POLICY, SMS_TENANT_DAILY_POLICY } from "../services/notification-fan-out";
import { InMemoryNotificationStore, type StoredTestDelivery } from "./fakes/in-memory-notification.store";
import { BARE_NOTIFICATION, findTypeWithTestTypes, NIGHTLY_SMS_NOTIFICATION, PLAIN_EMAIL_NOTIFICATION, SENSITIVE_INBOX_NOTIFICATION } from "./fakes/test-notification-types";

/** 2027-01-15 08:00 UTC. */
const NOW = 1_800_000_000_000;
const HOUR_MS = 3_600_000;
const USER_ID = "0193f2c4-0000-7000-8000-0000000000a1";
const TENANT_ID = "0193f2c4-0000-7000-8000-0000000000b1";
const BROADCAST_ID = "0193f2c4-0000-7000-8000-0000000000c1";
const PHONE = "+60123456789";

const SETTINGS: FanOutSettings = { pushEnabled: true, smsEnabled: true, smsAllowedCountries: ["60"], smsDailyLimitPerRecipient: 5, smsDailyLimitPerTenant: 50 };

/** An email port that answers what the test says, and keeps every template it was asked for. */
class ScriptedEmailRequests implements EmailRequestTransactionalPort {
	public readonly templates: BaseEmailTemplate<BaseEmailProps>[] = [];
	public answer: EmailSendResult = { ok: true, id: "email-log-1", mode: "queued" };

	public request<TProps extends BaseEmailProps>(template: BaseEmailTemplate<TProps>): Promise<EmailSendResult> {
		this.templates.push(template);
		return Promise.resolve(this.answer);
	}
}

const PROFILE: NotificationRecipientProfile = {
	userId: USER_ID,
	fullName: "Ada Lovelace",
	email: "ada@example.com",
	emailVerified: true,
	phone: PHONE,
	phoneVerified: true,
	locale: "en",
	isDeleted: false,
	isActive: true,
	surfaces: ["CUSTOMER", "MERCHANT", "ADMIN"],
	memberTenantIds: [],
};

let store: InMemoryNotificationStore;
let emails: ScriptedEmailRequests;
let limiter: RecordingRateLimiter;
let settings: FanOutSettings;
let sequence = 0;

beforeEach((): void => {
	store = new InMemoryNotificationStore((): number => NOW);
	emails = new ScriptedEmailRequests();
	limiter = new RecordingRateLimiter((): number => NOW);
	settings = SETTINGS;
	store.profiles.set(USER_ID, PROFILE);
	sequence = 0;
});

/** Stores a notification of `typeKey` with `payload` for the user (or a contact address), and returns its id. */
function notify(typeKey: string, payload: JsonObject, extra: Partial<StoredNotification> = {}): string {
	sequence += 1;
	const id = `0193f2c4-0000-7000-8000-${String(sequence).padStart(12, "0")}`;
	store.notifications.set(id, {
		id,
		recipientUserId: USER_ID,
		contactAddress: null,
		tenantId: null,
		typeKey,
		category: "ACCOUNT",
		payload,
		locale: "fr",
		broadcastId: null,
		fannedOutAt: null,
		notBefore: null,
		createdAt: NOW,
		attachment: null,
		...extra,
	});
	return id;
}

function fanOut(id: string): { readonly run: Promise<FanOutResult>; readonly fanOut: NotificationFanOut } {
	const instance = new NotificationFanOut({
		store,
		emails,
		limiter,
		clock: { now: (): EpochMs => epochMs(NOW) },
		settings,
		renderContext: { appName: "Starter", webUrl: "https://web.test", merchantUrl: "https://merchant.test", adminUrl: "https://admin.test" },
		unsubscribe: {
			forUser: (userId: string, category: NotificationCategory, tenantId: string | null): EmailUnsubscribeLinks => ({
				pageUrl: `https://web.test/unsubscribe/${userId}/${category}/${tenantId ?? "platform"}`,
				oneClickUrl: "https://api.test/one-click",
			}),
			forContactPoint: (address: string): EmailUnsubscribeLinks => ({ pageUrl: `https://web.test/unsubscribe/${address}`, oneClickUrl: "https://api.test/one-click" }),
		},
		findType: findTypeWithTestTypes,
	});
	return { run: instance.fanOut(id), fanOut: instance };
}

/** The deliveries recorded for one notification, as `CHANNEL:STATUS:reason`. */
function outcomes(id: string): string[] {
	return store.deliveries.filter((row: StoredTestDelivery): boolean => row.notificationId === id).map((row): string => `${row.channel}:${row.status}:${row.reason ?? "-"}`);
}

const TEST_PAYLOAD: JsonObject = { requestedBy: "Platform staff" };
const DECISION_PAYLOAD: JsonObject = { rewardId: "0193f2c4-0000-7000-8000-000000000002", rewardTitle: "Weekend 2-for-1", tenantSlug: "sunrise-cafe" };
const CREDITED_PAYLOAD: JsonObject = { rewardId: "0193f2c4-0000-7000-8000-000000000001", rewardTitle: "Free latte", claimTtlDays: 14 };

function addDevice(id: string, surface: "CUSTOMER" | "MERCHANT" | "ADMIN", extra: { readonly revokedAt?: number | null; readonly deviceLabel?: string | null } = {}): void {
	store.devices.set(id, {
		id,
		userId: USER_ID,
		platform: "IOS",
		surface,
		tokenCiphertext: "ciphertext",
		installationIdCiphertext: null,
		deviceLabel: extra.deviceLabel === undefined ? "Ada's iPhone" : extra.deviceLabel,
		revokedAt: extra.revokedAt ?? null,
		revokedReason: null,
	});
}

/** The person's platform-wide opt-in to marketing on `channels`. */
function marketingOptIns(channels: readonly NotificationChannel[]): StoredPreference[] {
	return channels.map((channel: NotificationChannel): StoredPreference => ({ tenantKey: "platform", category: "MARKETING", channel, enabled: true }));
}

/** The tenant's standing in `lifecycleState`. */
function standing(lifecycleState: TenantLifecycleState): TenantStanding {
	return { lifecycleState, displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null };
}

function quietSchedule(extra: Partial<StoredSchedule> = {}): StoredSchedule {
	return { quietHoursEnabled: true, quietStartMinute: 7 * 60, quietEndMinute: 10 * 60, timeZone: "UTC", digestFrequency: "OFF", ...extra };
}

describe("NotificationFanOut: whether it runs at all", () => {
	it("does nothing for a notification another worker already fanned out", async () => {
		const id = notify("notifications.test", TEST_PAYLOAD, { fannedOutAt: NOW - 1 });

		expect(await fanOut(id).run).toEqual({ notificationId: id, queued: [], signals: [], ran: false });
		expect(store.deliveries).toEqual([]);
	});

	it("does nothing before a scheduled notification's time, or for one that is gone", async () => {
		const scheduled = notify("notifications.test", TEST_PAYLOAD, { notBefore: NOW + HOUR_MS });

		expect((await fanOut(scheduled).run).ran).toBe(false);
		expect((await fanOut("0193f2c4-0000-7000-8000-ffffffffffff").run).ran).toBe(false);
	});

	it.each([
		["a type no longer in the catalog", "notifications.retired", TEST_PAYLOAD],
		["a payload its type refuses", "notifications.test", { requestedBy: "" }],
	])("claims but delivers nothing for %s", async (_case, typeKey, payload) => {
		const id = notify(typeKey, payload);

		expect((await fanOut(id).run).ran).toBe(true);
		expect(store.deliveries).toEqual([]);
		expect(store.inApps).toEqual([]);
	});
});

describe("NotificationFanOut: to a user, every channel", () => {
	it("writes an inbox row per surface, requests the email, and queues each push device and the SMS", async () => {
		addDevice("device-customer", "CUSTOMER");
		addDevice("device-admin", "ADMIN", { deviceLabel: null });
		addDevice("device-revoked", "MERCHANT", { revokedAt: NOW - HOUR_MS });
		const id = notify("notifications.test", TEST_PAYLOAD);

		const result = await fanOut(id).run;

		expect(outcomes(id)).toEqual(["IN_APP:DELIVERED:-", "EMAIL:QUEUED:-", "PUSH:QUEUED:-", "PUSH:QUEUED:-", "SMS:QUEUED:-"]);
		expect(store.inApps.map((row) => row.surface)).toEqual(["CUSTOMER", "MERCHANT", "ADMIN"]);
		expect(result.signals).toEqual([
			{ userId: USER_ID, surface: "CUSTOMER" },
			{ userId: USER_ID, surface: "MERCHANT" },
			{ userId: USER_ID, surface: "ADMIN" },
		]);
		expect(result.queued.map((entry) => entry.channel)).toEqual(["PUSH", "PUSH", "SMS"]);
		const destinations = store.deliveries.map((row) => row.maskedDestination);
		expect(destinations).toContain("Ada's iPhone");
		expect(destinations).toContain("IOS");
		expect(store.deliveries.find((row) => row.channel === "EMAIL")?.providerMessageId).toBe("email-log-1");
	});

	it("renders in the recipient's language, not the producer's", async () => {
		const id = notify("notifications.test", TEST_PAYLOAD, { locale: "fr" });

		await fanOut(id).run;

		expect(store.inApps.at(0)?.title).toBe("Test notification");
	});

	it("puts unsubscribe links on an email the person may opt out of, and none on a security email", async () => {
		const account = notify("notifications.test", TEST_PAYLOAD, { tenantId: TENANT_ID });
		store.tenants.set(TENANT_ID, { lifecycleState: "ACTIVE", displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null });
		await fanOut(account).run;
		const security = notify("notifications.test", TEST_PAYLOAD, { category: "SECURITY" });
		await fanOut(security).run;

		expect(emails.templates.map((template) => template.unsubscribeLinks()?.pageUrl ?? null)).toEqual([`https://web.test/unsubscribe/${USER_ID}/ACCOUNT/${TENANT_ID}`, null]);
	});

	it("records a simulated email as sent", async () => {
		emails.answer = { ok: true, id: "email-log-2", mode: "noop" };
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("EMAIL:SENT:-");
	});

	it.each<[EmailSendResult, string]>([
		[{ ok: false, reason: "rate-limited" }, "EMAIL:SUPPRESSED:cap"],
		[{ ok: false, reason: "persistence" }, "EMAIL:SUPPRESSED:suppressed-destination"],
	])("records a refused email request", async (answer, outcome) => {
		emails.answer = answer;
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain(outcome);
	});

	it("links the file in the email, with its preview when it has one", async () => {
		const picture = { name: "menu.png", mimeType: "image/png", sizeBytes: 2_048, width: 800, height: 600 } satisfies Partial<NotificationAttachment>;
		const stored: NotificationAttachment = { ...picture, path: "notifications/menu.png", previewPath: "notifications/menu-small.png" };
		const withPreview = notify("notifications.test", TEST_PAYLOAD, {
			attachment: { stored, links: { ...picture, url: "https://files.test/menu.png", previewUrl: "https://files.test/menu-small.png" } },
		});
		const withoutPreview = notify("notifications.test", TEST_PAYLOAD, {
			attachment: {
				stored,
				links: { ...picture, name: "menu.pdf", mimeType: "application/pdf", width: null, height: null, url: "https://files.test/menu.pdf", previewUrl: null },
			},
		});

		await fanOut(withPreview).run;
		await fanOut(withoutPreview).run;

		const [first, second] = emails.templates.map((template) => template.props);
		expect(first).toMatchObject({ attachmentName: "menu.png", attachmentUrl: "https://files.test/menu.png", attachmentPreviewUrl: "https://files.test/menu-small.png" });
		expect(second).toMatchObject({ attachmentName: "menu.pdf", attachmentUrl: "https://files.test/menu.pdf" });
		expect(second).not.toHaveProperty("attachmentPreviewUrl");
		expect(store.inApps.at(0)?.attachment).toEqual(stored);
	});
});

describe("NotificationFanOut: who may receive it", () => {
	it.each([
		["has no account", null],
		["deleted their account", { ...PROFILE, isDeleted: true }],
		["is deactivated", { ...PROFILE, isActive: false }],
	])("suppresses every channel when the recipient %s", async (_case, profile) => {
		if (profile === null) {
			store.profiles.clear();
		} else {
			store.profiles.set(USER_ID, profile);
		}
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toEqual([
			"IN_APP:SUPPRESSED:recipient-deleted",
			"EMAIL:SUPPRESSED:recipient-deleted",
			"PUSH:SUPPRESSED:recipient-deleted",
			"SMS:SUPPRESSED:recipient-deleted",
		]);
	});

	it.each([
		["suspended", standing("SUSPENDED")],
		["gone", null],
	])("silences a tenant's notification when the tenant is %s", async (_case, standing) => {
		if (standing !== null) {
			store.tenants.set(TENANT_ID, standing);
		}
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD, { tenantId: TENANT_ID });

		await fanOut(id).run;

		expect(outcomes(id)).toEqual(["IN_APP:SUPPRESSED:tenant-inactive", "PUSH:SUPPRESSED:tenant-inactive"]);
	});

	it("still delivers a security notice about a suspended tenant, and a restricted tenant's notices", async () => {
		store.tenants.set(TENANT_ID, { lifecycleState: "SUSPENDED", displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null });
		const security = notify("notifications.test", TEST_PAYLOAD, { tenantId: TENANT_ID, category: "SECURITY" });
		await fanOut(security).run;
		store.tenants.set(TENANT_ID, { lifecycleState: "RESTRICTED", displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null });
		const restricted = notify("rewards.reward-approved", DECISION_PAYLOAD, { tenantId: TENANT_ID });
		await fanOut(restricted).run;

		expect(outcomes(security)).toContain("IN_APP:DELIVERED:-");
		expect(outcomes(restricted)).toContain("IN_APP:DELIVERED:-");
	});

	it("suppresses a merchant notice for someone who does not use the merchant app", async () => {
		store.profiles.set(USER_ID, { ...PROFILE, surfaces: ["CUSTOMER"] });
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toEqual(["IN_APP:SUPPRESSED:surface", "PUSH:SUPPRESSED:surface"]);
	});
});

describe("NotificationFanOut: marketing consent", () => {
	const marketing = (tenantId: string | null): string => notify("notifications.test", TEST_PAYLOAD, { category: "MARKETING", tenantId });

	beforeEach((): void => {
		store.tenants.set(TENANT_ID, { lifecycleState: "ACTIVE", displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null });
		store.storedPreferences.set(USER_ID, marketingOptIns(["IN_APP", "EMAIL", "PUSH", "SMS"]));
	});

	it("suppresses marketing without consent", async () => {
		const id = marketing(null);

		await fanOut(id).run;

		expect(outcomes(id).every((outcome) => outcome.endsWith("no-consent"))).toBe(true);
	});

	it("delivers marketing with the platform's consent", async () => {
		store.consents.set(`${USER_ID}|platform`, true);
		const id = marketing(null);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("IN_APP:DELIVERED:-");
	});

	it("never sends a tenant's marketing to its own staff, or to someone who left it, whatever their consent", async () => {
		store.consents.set(`${USER_ID}|${TENANT_ID}`, true);
		store.profiles.set(USER_ID, { ...PROFILE, memberTenantIds: [TENANT_ID] });
		const staff = marketing(TENANT_ID);
		await fanOut(staff).run;
		store.profiles.set(USER_ID, PROFILE);
		store.leftTenants.add(`${USER_ID}|${TENANT_ID}`);
		const former = marketing(TENANT_ID);
		await fanOut(former).run;

		expect(outcomes(staff).every((outcome) => outcome.endsWith("no-consent"))).toBe(true);
		expect(outcomes(former).every((outcome) => outcome.endsWith("no-consent"))).toBe(true);
	});

	it("sends a tenant's marketing to a customer who consented to it", async () => {
		store.consents.set(`${USER_ID}|${TENANT_ID}`, true);
		const id = marketing(TENANT_ID);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("IN_APP:DELIVERED:-");
	});
});

describe("NotificationFanOut: preferences and fallbacks", () => {
	it("suppresses a channel the person turned off, and keeps the ones a category locks on", async () => {
		store.storedPreferences.set(USER_ID, [
			{ tenantKey: "platform", category: "ACCOUNT", channel: "PUSH", enabled: false },
			{ tenantKey: "platform", category: "SECURITY", channel: "EMAIL", enabled: false },
		]);
		addDevice("device-customer", "CUSTOMER");
		const account = notify("notifications.test", TEST_PAYLOAD);
		const security = notify("notifications.test", TEST_PAYLOAD, { category: "SECURITY" });

		await fanOut(account).run;
		await fanOut(security).run;

		expect(outcomes(account)).toContain("PUSH:SUPPRESSED:preference");
		expect(outcomes(security)).toContain("EMAIL:QUEUED:-");
	});

	it("lets a tenant's own setting win over the platform one", async () => {
		store.tenants.set(TENANT_ID, { lifecycleState: "ACTIVE", displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null });
		store.storedPreferences.set(USER_ID, [
			{ tenantKey: "platform", category: "ACCOUNT", channel: "IN_APP", enabled: true },
			{ tenantKey: TENANT_ID, category: "ACCOUNT", channel: "IN_APP", enabled: false },
		]);
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD, { tenantId: TENANT_ID });

		await fanOut(id).run;

		expect(outcomes(id)).toContain("IN_APP:SUPPRESSED:preference");
	});

	it("falls back to email when a push cannot be delivered (no device on that surface)", async () => {
		addDevice("device-customer", "CUSTOMER");
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toEqual(["IN_APP:DELIVERED:-", "PUSH:SUPPRESSED:no-device", "EMAIL:QUEUED:-"]);
	});

	it("falls back even when the person turned the fallback channel off (it is the only way to reach them)", async () => {
		store.storedPreferences.set(USER_ID, [{ tenantKey: "platform", category: "ACCOUNT", channel: "EMAIL", enabled: false }]);
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("EMAIL:QUEUED:-");
	});

	it("does not fall back when push is switched off for the whole platform (not this person's problem)", async () => {
		settings = { ...SETTINGS, pushEnabled: false };
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toEqual(["IN_APP:DELIVERED:-", "PUSH:SUPPRESSED:provider-disabled"]);
	});
});

describe("NotificationFanOut: destinations", () => {
	it("suppresses an email to an address that bounced or complained", async () => {
		const { destinationHash } = await import("../../domain/policies/mask-destination");
		store.suppressions.add(`EMAIL|${destinationHash(PROFILE.email)}`);
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("EMAIL:SUPPRESSED:suppressed-destination");
		expect(emails.templates).toEqual([]);
	});

	it.each([
		["no phone", { ...PROFILE, phone: null }],
		["an unverified phone", { ...PROFILE, phoneVerified: false }],
	])("does not text someone with %s", async (_case, profile) => {
		store.profiles.set(USER_ID, profile);
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("SMS:SUPPRESSED:unverified-phone");
	});

	it("does not text a country the platform does not send to, or when SMS is switched off", async () => {
		store.profiles.set(USER_ID, { ...PROFILE, phone: "+15550100" });
		const abroad = notify("notifications.test", TEST_PAYLOAD);
		await fanOut(abroad).run;
		settings = { ...SETTINGS, smsEnabled: false };
		const off = notify("notifications.test", TEST_PAYLOAD);
		await fanOut(off).run;

		expect(outcomes(abroad)).toContain("SMS:SUPPRESSED:country-not-allowed");
		expect(outcomes(off)).toContain("SMS:SUPPRESSED:provider-disabled");
	});

	it("stops texting a number past its daily cap, and a tenant past its own", async () => {
		settings = { ...SETTINGS, smsDailyLimitPerRecipient: 1, smsDailyLimitPerTenant: 1 };
		const first = notify("notifications.test", TEST_PAYLOAD);
		const second = notify("notifications.test", TEST_PAYLOAD);
		await fanOut(first).run;
		await fanOut(second).run;

		expect(outcomes(first)).toContain("SMS:QUEUED:-");
		expect(outcomes(second)).toContain("SMS:SUPPRESSED:cap");
		expect(limiter.policiesCounted()).toEqual([SMS_RECIPIENT_DAILY_POLICY, SMS_RECIPIENT_DAILY_POLICY]);

		store.tenants.set(TENANT_ID, { lifecycleState: "ACTIVE", displayName: "Sunrise", logoUrl: null, broadcastsDisabledAt: null });
		store.profiles.set(USER_ID, { ...PROFILE, phone: "+60111111111" });
		const tenantFirst = notify("notifications.test", TEST_PAYLOAD, { tenantId: TENANT_ID });
		await fanOut(tenantFirst).run;
		store.profiles.set(USER_ID, { ...PROFILE, phone: "+60122222222" });
		const tenantSecond = notify("notifications.test", TEST_PAYLOAD, { tenantId: TENANT_ID });
		await fanOut(tenantSecond).run;

		expect(outcomes(tenantFirst)).toContain("SMS:QUEUED:-");
		expect(outcomes(tenantSecond)).toContain("SMS:SUPPRESSED:cap");
		expect(limiter.policiesCounted()).toContain(SMS_TENANT_DAILY_POLICY);
	});
});

describe("NotificationFanOut: quiet hours, grouping and digests", () => {
	it("holds a normal push until quiet hours end", async () => {
		store.schedules.set(USER_ID, quietSchedule());
		addDevice("device-merchant", "MERCHANT");
		const id = notify("rewards.reward-approved", DECISION_PAYLOAD);

		const result = await fanOut(id).run;

		const push = store.deliveries.find((row) => row.channel === "PUSH");
		expect(push?.status).toBe("HELD");
		expect(push?.reason).toBe("quiet-hours");
		expect(push?.heldUntil).toBe(NOW + 2 * HOUR_MS);
		expect(result.queued).toEqual([]);
	});

	it("holds a normal SMS in quiet hours too, but never an immediate one", async () => {
		store.schedules.set(USER_ID, quietSchedule());
		const immediate = notify("notifications.test", TEST_PAYLOAD);
		const normal = notify(NIGHTLY_SMS_NOTIFICATION.key, { word: "morning" });

		await fanOut(immediate).run;
		await fanOut(normal).run;

		expect(outcomes(immediate)).toContain("SMS:QUEUED:-");
		expect(outcomes(normal)).toEqual(["SMS:HELD:quiet-hours"]);
		expect(store.deliveries.find((row) => row.notificationId === normal)?.heldUntil).toBe(NOW + 2 * HOUR_MS);
	});

	it("folds a repeat into the unread inbox row and skips its email", async () => {
		const first = notify("rewards.referrer-credited", CREDITED_PAYLOAD, { category: "TRANSACTIONAL" });
		await fanOut(first).run;
		const second = notify("rewards.referrer-credited", CREDITED_PAYLOAD, { category: "TRANSACTIONAL" });
		const run = fanOut(second);
		const result = await run.run;
		await run.fanOut.applyGroupUpdates();

		expect(outcomes(second)).toEqual(["IN_APP:DELIVERED:grouping", "EMAIL:SUPPRESSED:grouping", "PUSH:SUPPRESSED:no-device", ...[]]);
		expect(store.inApps).toHaveLength(1);
		expect(store.inApps.at(0)?.groupCount).toBe(2);
		expect(result.signals).toEqual([{ userId: USER_ID, surface: "CUSTOMER" }]);
	});

	it("holds a digestible email for the person's digest", async () => {
		store.schedules.set(USER_ID, quietSchedule({ quietHoursEnabled: false, digestFrequency: "DAILY" }));
		const id = notify("rewards.referrer-credited", CREDITED_PAYLOAD, { category: "TRANSACTIONAL" });

		await fanOut(id).run;

		const email = store.deliveries.find((row) => row.channel === "EMAIL");
		expect(email?.status).toBe("HELD");
		expect(email?.reason).toBe("digest");
		expect(email?.heldUntil).toBe(NOW + 24 * HOUR_MS);
		expect(emails.templates).toEqual([]);
	});
});

describe("NotificationFanOut: to a bare phone number or address", () => {
	it("texts a one-time code to a number with no account, and keeps it out of any inbox", async () => {
		const id = notify("security.phone-code", PHONE_CODE_NOTIFICATION.declaration.toJson({ code: "482913" }), {
			recipientUserId: null,
			contactAddress: PHONE,
			category: "SECURITY",
		});

		const result = await fanOut(id).run;

		expect(outcomes(id)).toEqual(["SMS:QUEUED:-"]);
		expect(result.queued.map((entry) => entry.channel)).toEqual(["SMS"]);
		expect(store.inApps).toEqual([]);
	});

	it("suppresses a code to a number that opted out", async () => {
		const { destinationHash } = await import("../../domain/policies/mask-destination");
		store.suppressions.add(`SMS|${destinationHash(PHONE)}`);
		const id = notify("security.phone-code", { code: "482913" }, { recipientUserId: null, contactAddress: PHONE, category: "SECURITY" });

		await fanOut(id).run;

		expect(outcomes(id)).toEqual(["SMS:SUPPRESSED:suppressed-destination"]);
	});

	it.each([
		["a type that never goes to bare addresses", "notifications.test", TEST_PAYLOAD, PHONE],
		["no address at all", "security.phone-code", { code: "482913" }, null],
		["an email address for an SMS-only type", "security.phone-code", { code: "482913" }, "ada@example.com"],
	])("delivers nothing for %s", async (_case, typeKey, payload, contactAddress) => {
		const id = notify(typeKey, payload, { recipientUserId: null, contactAddress, category: "SECURITY" });

		await fanOut(id).run;

		expect(outcomes(id)).toEqual([]);
	});
});

describe("NotificationFanOut: broadcasts", () => {
	const RICH_BODY: JsonObject = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Doors open at nine." }] }] };
	const broadcastPayload = (): JsonObject =>
		BROADCAST_MESSAGE_NOTIFICATION.declaration.toJson({ ...BROADCAST_MESSAGE_NOTIFICATION.declaration.samplePayload, broadcastId: BROADCAST_ID });

	beforeEach((): void => {
		store.consents.set(`${USER_ID}|platform`, true);
		store.storedPreferences.set(USER_ID, marketingOptIns(["IN_APP", "EMAIL", "PUSH"]));
	});

	it("delivers a live broadcast with its rich body and sender in the inbox and its own email layout", async () => {
		store.broadcasts.set(BROADCAST_ID, { richBody: RICH_BODY, senderName: "Sunrise Café", senderLogoUrl: "https://files.test/logo.png", stopped: false });
		const id = notify("broadcasts.message", broadcastPayload(), { category: "MARKETING", broadcastId: BROADCAST_ID });

		await fanOut(id).run;

		expect(store.inApps.at(0)).toMatchObject({ richBody: RICH_BODY, senderName: "Sunrise Café", senderLogoUrl: "https://files.test/logo.png", broadcastId: BROADCAST_ID });
		expect(emails.templates.map((template) => template.key)).toEqual(["broadcast"]);
		expect(emails.templates.at(0)?.props).toMatchObject({ senderName: "Sunrise Café" });
		expect(JSON.stringify(emails.templates.at(0)?.props)).toContain("Doors open at nine.");
	});

	it.each([
		["stopped", { richBody: RICH_BODY, senderName: "Sunrise Café", senderLogoUrl: null, stopped: true }],
		["gone", null],
	])("suppresses every channel of a broadcast that was %s before this recipient's turn", async (_case, content) => {
		if (content !== null) {
			store.broadcasts.set(BROADCAST_ID, content);
		}
		const id = notify("broadcasts.message", broadcastPayload(), { category: "MARKETING", broadcastId: BROADCAST_ID });

		await fanOut(id).run;

		expect(outcomes(id)).toEqual(["IN_APP:SUPPRESSED:broadcast-stopped", "EMAIL:SUPPRESSED:broadcast-stopped", "PUSH:SUPPRESSED:broadcast-stopped"]);
	});

	it("titles a broadcast email with the sender's name when its type renders no subject", async () => {
		store.broadcasts.set(BROADCAST_ID, { richBody: RICH_BODY, senderName: "Sunrise Café", senderLogoUrl: null, stopped: false });
		const id = notify(BARE_NOTIFICATION.key, { word: "hello" }, { category: "ACCOUNT", broadcastId: BROADCAST_ID });

		await fanOut(id).run;

		expect(emails.templates.map((template) => template.props)).toEqual([expect.objectContaining({ title: "Sunrise Café", senderName: "Sunrise Café" })]);
	});
});

describe("NotificationFanOut: types that render less, and bare addresses", () => {
	it("never keeps a sensitive notice in the inbox", async () => {
		const id = notify(SENSITIVE_INBOX_NOTIFICATION.key, { word: "secret" }, { category: "SECURITY" });

		await fanOut(id).run;

		expect(store.inApps).toEqual([]);
	});

	it("writes no inbox row and requests no email for a type that renders neither", async () => {
		const id = notify(BARE_NOTIFICATION.key, { word: "bare" });

		await fanOut(id).run;

		expect(store.inApps).toEqual([]);
		expect(emails.templates).toEqual([]);
	});

	it("emails a bare address with its own unsubscribe link, or records it suppressed", async () => {
		const guest = "guest@example.test";
		const sent = notify(PLAIN_EMAIL_NOTIFICATION.key, { word: "welcome" }, { recipientUserId: null, contactAddress: guest });
		await fanOut(sent).run;
		expect(outcomes(sent)).toEqual(["EMAIL:QUEUED:-"]);
		expect(emails.templates.map((template) => template.unsubscribeLinks()?.pageUrl)).toEqual([`https://web.test/unsubscribe/${guest}`]);

		store.suppressions.add(`EMAIL|${destinationHash(guest)}`);
		const suppressed = notify(PLAIN_EMAIL_NOTIFICATION.key, { word: "welcome" }, { recipientUserId: null, contactAddress: guest });
		await fanOut(suppressed).run;
		expect(outcomes(suppressed)).toEqual(["EMAIL:SUPPRESSED:suppressed-destination"]);
	});

	it("records nothing for a bare address whose type renders no email", async () => {
		const id = notify(BARE_NOTIFICATION.key, { word: "bare" }, { recipientUserId: null, contactAddress: "guest@example.test" });

		await fanOut(id).run;

		expect(outcomes(id)).toEqual([]);
	});

	it("records an SMS to a person's phone suppressed once that number opted out", async () => {
		store.suppressions.add(`SMS|${destinationHash(PHONE)}`);
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("SMS:SUPPRESSED:suppressed-destination");
	});

	it("records an SMS suppressed where SMS is turned off", async () => {
		settings = { ...SETTINGS, smsEnabled: false };
		const id = notify("notifications.test", TEST_PAYLOAD);

		await fanOut(id).run;

		expect(outcomes(id)).toContain("SMS:SUPPRESSED:provider-disabled");
	});
});
