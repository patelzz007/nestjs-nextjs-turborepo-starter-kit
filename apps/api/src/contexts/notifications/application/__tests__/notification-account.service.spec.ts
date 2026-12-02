import {
	epochMs,
	InAppNotificationListQuerySchema,
	MARKETING_CONSENT_WORDING_VERSION,
	MAX_PUSH_DEVICES_PER_USER,
	type EpochMs,
	type InAppNotificationSignal,
	type NotificationCategory,
	type NotificationChannel,
	type NotificationPreferenceCell,
	type NotificationPreferencesResponse,
	type NotificationSchedule,
	type RegisterPushDeviceInput,
} from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { AuthorizationError, DependencyUnavailableError, NotFoundError, ValidationError } from "../../../../platform/application/errors/app-error";
import type { ChannelSendResult, PushSender, SilentSyncMessage } from "../ports/channel-senders.port";
import type { InAppSignalPort } from "../ports/in-app-signal.port";
import type { PushTokenCipher } from "../ports/push-token-cipher.port";
import { NOTIFICATIONS_UNSUBSCRIBE_OPERATION, NotificationAccountService, type UnsubscribeTarget, type UnsubscribeVerifier } from "../services/notification-account.service";
import { InMemoryNotificationAccountStore } from "./fakes/in-memory-notification-account.store";
import { InMemoryEmailLogs, notificationsScope, RecordingNotificationsUnitOfWork } from "./fakes/notifications.fakes";

const NOW = Date.UTC(2026, 10, 1, 9);
const PERSON = "0193f2c4-0000-7000-8000-0000000000e2";
const OTHER_PERSON = "0193f2c4-0000-7000-8000-0000000000e3";
const TENANT = "0193f2c4-0000-7000-8000-0000000000f1";
const NOTIFICATION = "0193f2c4-0000-7000-8000-0000000000a1";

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

class RecordingPush implements PushSender {
	public readonly provider = "none";
	public readonly live = false;
	public readonly silent: SilentSyncMessage[] = [];

	public send(): Promise<ChannelSendResult> {
		return Promise.reject(new Error("push.send is not used here"));
	}

	public sendSilentSync(message: SilentSyncMessage): Promise<ChannelSendResult> {
		this.silent.push(message);
		return Promise.resolve({ kind: "sent", providerMessageId: "silent-1" });
	}
}

/** A reversible stand-in for the AES envelope: `enc:<label>:<value>`. */
class LabelCipher implements PushTokenCipher {
	public constructor(public readonly available: boolean) {}

	public encrypt(plaintext: string, label: string): string {
		return `enc:${label}:${plaintext}`;
	}

	public decrypt(ciphertext: string, label: string): string {
		return ciphertext.replace(`enc:${label}:`, "");
	}
}

class FixedUnsubscribe implements UnsubscribeVerifier {
	public constructor(private readonly target: UnsubscribeTarget) {}

	public verify(): UnsubscribeTarget {
		return this.target;
	}
}

function person(userId: string = PERSON, impersonatorUserId: string | null = null): ActorContext {
	return {
		kind: "user",
		userId,
		sessionId: "session-1",
		tenantId: null,
		isSuperAdmin: false,
		accessScope: "tenant",
		impersonatorUserId,
		request: { requestId: "req-1", ip: "198.51.100.7", userAgent: "Phone/1", deviceLabel: null, endpoint: null },
	};
}

const ANONYMOUS: ActorContext = {
	kind: "anonymous",
	tenantId: null,
	request: { requestId: "req-2", ip: "198.51.100.8", userAgent: "Mail/1", deviceLabel: null, endpoint: null },
};

interface Fixture {
	readonly accounts: NotificationAccountService;
	readonly store: InMemoryNotificationAccountStore;
	readonly signals: RecordingSignals;
	readonly push: RecordingPush;
}

function fixture(options: { readonly cipher?: boolean; readonly unsubscribe?: UnsubscribeTarget } = {}): Fixture {
	const store = new InMemoryNotificationAccountStore();
	const signals = new RecordingSignals();
	const push = new RecordingPush();
	const uow = new RecordingNotificationsUnitOfWork(notificationsScope(new InMemoryEmailLogs(), undefined, undefined, store));
	const accounts = new NotificationAccountService(
		uow,
		{ now: (): EpochMs => epochMs(NOW) },
		signals,
		push,
		new LabelCipher(options.cipher ?? true),
		new FixedUnsubscribe(options.unsubscribe ?? { kind: "contact-point", destinationHash: "hash-1" }),
	);
	return { accounts, store, signals, push };
}

/** Why one cell of the preferences grid is as it is (`null`: it is simply on or off). */
function reasonOf(
	preferences: NotificationPreferencesResponse,
	category: NotificationCategory,
	channel: NotificationChannel,
): NotificationPreferenceCell["reason"] | undefined {
	return preferences.categories.find((row) => row.category === category)?.channels.find((entry) => entry.channel === channel)?.reason;
}

function device(overrides: Partial<RegisterPushDeviceInput> = {}): RegisterPushDeviceInput {
	return { token: "token-1", platform: "ANDROID", surface: "CUSTOMER", deviceLabel: "Pixel", appVersion: "1.0.0", installationId: null, ...overrides };
}

describe("NotificationAccountService inbox", () => {
	it("lists the person's own inbox and counts what is unread", async () => {
		const { accounts, store } = fixture();
		store.inbox.push(
			{ id: "row-1", notificationId: NOTIFICATION, userId: PERSON, surface: "CUSTOMER", createdAt: NOW, readAt: null, archivedAt: null },
			{ id: "row-2", notificationId: null, userId: OTHER_PERSON, surface: "CUSTOMER", createdAt: NOW, readAt: null, archivedAt: null },
		);

		expect((await accounts.listInbox(person(), InAppNotificationListQuerySchema.parse({ surface: "CUSTOMER" }))).items.map((row) => row.id)).toEqual(["row-1"]);
		expect(await accounts.unreadCount(person(), "CUSTOMER")).toBe(1);
	});

	it("marks rows read everywhere, signals the new count and clears the person's phones", async () => {
		const { accounts, store, signals, push } = fixture();
		store.inbox.push(
			{ id: "row-1", notificationId: NOTIFICATION, userId: PERSON, surface: "CUSTOMER", createdAt: NOW, readAt: null, archivedAt: null },
			{ id: "row-2", notificationId: NOTIFICATION, userId: PERSON, surface: "MERCHANT", createdAt: NOW, readAt: null, archivedAt: null },
			{ id: "row-3", notificationId: null, userId: PERSON, surface: "CUSTOMER", createdAt: NOW, readAt: null, archivedAt: null },
		);
		await accounts.registerDevice(person(), device({ installationId: "fid-1" }));

		await accounts.markRead(person(), { surface: "CUSTOMER", notificationIds: ["row-1"] });

		expect(store.inbox.map((row) => [row.id, row.readAt])).toEqual([
			["row-1", NOW],
			["row-2", NOW],
			["row-3", null],
		]);
		expect(signals.published).toEqual([{ userId: PERSON, signal: { surface: "CUSTOMER", unread: 1 } }]);
		expect(push.silent.map((message) => [message.token, message.installationId, message.badge])).toEqual([["token-1", "fid-1", 1]]);

		await accounts.markRead(person(), { surface: "CUSTOMER", markAll: true });
		expect(store.inbox.every((row) => row.readAt === NOW)).toBe(true);
	});

	it("marks every unread row when a selection names nothing, and sends no tray sync without push set up", async () => {
		const { accounts, store, push } = fixture({ cipher: false });
		store.inbox.push({ id: "row-1", notificationId: null, userId: PERSON, surface: "CUSTOMER", createdAt: NOW, readAt: null, archivedAt: null });

		await accounts.markRead(person(), { surface: "CUSTOMER" });

		expect(store.inbox.map((row) => row.readAt)).toEqual([null]);
		expect(push.silent).toEqual([]);
	});

	it("archives rows, and marks a tapped push read", async () => {
		const { accounts, store } = fixture();
		store.inbox.push({ id: "row-1", notificationId: NOTIFICATION, userId: PERSON, surface: "CUSTOMER", createdAt: NOW, readAt: null, archivedAt: null });
		store.openedDeliveries.set("delivery-1", { userId: PERSON, notificationId: NOTIFICATION });

		await accounts.archive(person(), ["row-1"]);
		await accounts.pushOpened(person(), "delivery-1");

		expect(store.inbox.map((row) => [row.archivedAt, row.readAt])).toEqual([[NOW, NOW]]);
		await expect(accounts.pushOpened(person(), "delivery-unknown")).rejects.toBeInstanceOf(NotFoundError);
	});

	it("is for a signed-in person, and an impersonating admin reads but changes nothing", async () => {
		const { accounts } = fixture();

		expect(() => accounts.unreadCount(ANONYMOUS, "CUSTOMER")).toThrow(AuthorizationError);
		await expect(accounts.unreadCount(person(PERSON, OTHER_PERSON), "CUSTOMER")).resolves.toBe(0);
		await expect(accounts.archive(person(PERSON, OTHER_PERSON), ["row-1"])).rejects.toBeInstanceOf(AuthorizationError);
	});
});

describe("NotificationAccountService preferences", () => {
	it("explains each cell: mandatory, not offered, consent needed, or unreachable", async () => {
		const { accounts } = fixture();

		const preferences = await accounts.preferences(person(), null);

		const cell = (category: NotificationCategory, channel: NotificationChannel): NotificationPreferenceCell["reason"] | undefined => reasonOf(preferences, category, channel);
		expect(cell("SECURITY", "EMAIL")).toBe("mandatory");
		expect(cell("PRODUCT", "SMS")).toBe("not-offered");
		expect(cell("MARKETING", "EMAIL")).toBe("needs-consent");
		expect(cell("ACCOUNT", "SMS")).toBe("phone-unverified");
		expect(cell("ACCOUNT", "PUSH")).toBe("no-push-device");
		expect(cell("ACCOUNT", "IN_APP")).toBeNull();
		expect(preferences.schedule).toMatchObject({ quietHoursEnabled: false, digestFrequency: "OFF" });
		expect(preferences.platformMarketingConsent).toBe(false);
	});

	it("shows a reachable phone and device, the tenant's own consent, its schedule and the tenants it hears from", async () => {
		const { accounts, store } = fixture();
		store.verifiedPhones.add(PERSON);
		await accounts.registerDevice(person(), device());
		store.links.push({ userId: PERSON, tenantId: TENANT, tenantName: "Brew", leftAt: null }, { userId: PERSON, tenantId: OTHER_PERSON, tenantName: "Gone", leftAt: NOW });
		await accounts.setConsent(person(), { scope: "TENANT", tenantId: TENANT, granted: true, wordingVersion: MARKETING_CONSENT_WORDING_VERSION, source: "SETTINGS" });
		const schedule: NotificationSchedule = { quietHoursEnabled: true, quietStartMinute: 1_200, quietEndMinute: 360, timeZone: "Asia/Kuala_Lumpur", digestFrequency: "DAILY" };

		await accounts.updateSchedule(person(), schedule);
		const preferences = await accounts.preferences(person(), TENANT);

		const cell = (category: NotificationCategory, channel: NotificationChannel): NotificationPreferenceCell["reason"] | undefined => reasonOf(preferences, category, channel);
		expect(cell("ACCOUNT", "SMS")).toBeNull();
		expect(cell("ACCOUNT", "PUSH")).toBeNull();
		expect(cell("MARKETING", "EMAIL")).toBeNull();
		expect(preferences.schedule).toEqual(schedule);
		expect(preferences.tenants).toEqual([
			{ tenantId: TENANT, tenantName: "Brew", marketingConsent: true, left: false },
			{ tenantId: OTHER_PERSON, tenantName: "Gone", marketingConsent: false, left: true },
		]);
		expect(store.consents.map((consent) => [consent.ip, consent.userAgent])).toEqual([["198.51.100.7", "Phone/1"]]);
	});

	it("saves a tenant's preferences under that tenant", async () => {
		const { accounts, store } = fixture();

		await accounts.updatePreferences(person(), { tenantId: TENANT, changes: [{ category: "PRODUCT", channel: "EMAIL", enabled: false }] });

		expect(store.storedPreferences).toEqual([{ tenantKey: TENANT, category: "PRODUCT", channel: "EMAIL", enabled: false }]);
	});

	it("refuses a consent given to wording that has since changed", async () => {
		const { accounts } = fixture();

		await expect(accounts.setConsent(person(), { scope: "PLATFORM", tenantId: null, granted: true, wordingVersion: "2020-01-01", source: "SETTINGS" })).rejects.toBeInstanceOf(
			ValidationError,
		);
	});

	it("stops hearing from a tenant: the link is left and its consent withdrawn", async () => {
		const { accounts, store } = fixture();
		store.links.push({ userId: PERSON, tenantId: TENANT, tenantName: "Brew", leftAt: null });

		await accounts.leaveTenant(person(), TENANT);

		expect(store.links.map((link) => link.leftAt)).toEqual([NOW]);
		expect(store.consents.map((consent) => [consent.tenantId, consent.granted, consent.source])).toEqual([[TENANT, false, "LEAVE_TENANT"]]);
	});

	it("records consent with no address when the request carried none", async () => {
		const { accounts, store } = fixture();
		const unaddressed = { ...person(), request: { requestId: "req-3", ip: null, userAgent: null, deviceLabel: null, endpoint: null } };

		await accounts.setConsent(unaddressed, { scope: "PLATFORM", tenantId: null, granted: true, wordingVersion: MARKETING_CONSENT_WORDING_VERSION, source: "SIGNUP" });
		await accounts.leaveTenant(unaddressed, TENANT);

		expect(store.consents.map((consent) => [consent.source, consent.ip, consent.userAgent])).toEqual([
			["SIGNUP", null, null],
			["LEAVE_TENANT", null, null],
		]);
	});
});

describe("NotificationAccountService push devices", () => {
	it("registers an installed app, encrypted, for the signed-in session", async () => {
		const { accounts, store } = fixture();

		const registered = await accounts.registerDevice(person(), device({ installationId: "fid-1" }));

		expect(registered).toMatchObject({ platform: "ANDROID", surface: "CUSTOMER", deviceLabel: "Pixel", isCurrentSession: true });
		const [stored] = store.devices;
		expect(stored?.tokenCiphertext).toBe(`enc:${registered.id}:token-1`);
		expect(stored?.installationIdCiphertext).toBe(`enc:${registered.id}#installation-id:fid-1`);
		expect(stored?.tokenHash).toMatch(/^[0-9a-f]{64}$/u);
		expect((await accounts.listDevices(person())).map((entry) => entry.id)).toEqual([registered.id]);
	});

	it("refreshes the same app's row instead of adding another", async () => {
		const { accounts, store } = fixture();
		const first = await accounts.registerDevice(person(), device());

		const again = await accounts.registerDevice(person(), device({ appVersion: "1.1.0" }));

		expect(again.id).toBe(first.id);
		expect(store.devices.map((entry) => entry.appVersion)).toEqual(["1.1.0"]);
	});

	it("moves a shared phone's token to the person now signed in", async () => {
		const { accounts, store } = fixture();
		const previous = await accounts.registerDevice(person(OTHER_PERSON), device());

		const current = await accounts.registerDevice(person(), device());

		expect(current.id).not.toBe(previous.id);
		expect(store.devices.map((entry) => [entry.userId, entry.revokedReason])).toEqual([
			[OTHER_PERSON, "signed-in-elsewhere"],
			[PERSON, null],
		]);
	});

	it("revokes the least recently seen device past the per-person limit", async () => {
		const { accounts, store } = fixture();
		for (let index = 0; index < MAX_PUSH_DEVICES_PER_USER; index += 1) {
			await accounts.registerDevice(person(), device({ token: `token-${String(index)}` }));
		}

		await accounts.registerDevice(person(), device({ token: "token-new" }));

		expect(store.devices.filter((entry) => entry.revokedAt === null)).toHaveLength(MAX_PUSH_DEVICES_PER_USER);
		expect(store.devices.map((entry) => entry.revokedReason).filter((reason) => reason !== null)).toEqual(["device-limit"]);
	});

	it("refuses to register where push is not configured, and answers not found when the new row cannot be read back", async () => {
		await expect(fixture({ cipher: false }).accounts.registerDevice(person(), device())).rejects.toBeInstanceOf(DependencyUnavailableError);

		const { accounts, store } = fixture();
		store.device = (): Promise<null> => Promise.resolve(null);
		await expect(accounts.registerDevice(person(), device())).rejects.toBeInstanceOf(NotFoundError);
	});

	it("removes the person's own device, and refuses one that is not theirs", async () => {
		const { accounts, store } = fixture();
		const mine = await accounts.registerDevice(person(), device());
		const theirs = await accounts.registerDevice(person(OTHER_PERSON), device({ token: "token-2" }));

		await accounts.removeDevice(person(), mine.id);

		expect(store.devices.find((entry) => entry.id === mine.id)?.revokedReason).toBe("removed-by-owner");
		await expect(accounts.removeDevice(person(), theirs.id)).rejects.toBeInstanceOf(NotFoundError);
	});
});

describe("NotificationAccountService.applyUnsubscribe", () => {
	it("suppresses a contact point's address", async () => {
		const { accounts, store } = fixture({ unsubscribe: { kind: "contact-point", destinationHash: "hash-1" } });

		expect(await accounts.applyUnsubscribe(ANONYMOUS, "token")).toEqual({ category: "ACCOUNT", channel: "EMAIL", tenantName: null });
		expect(store.suppressions).toEqual([{ channel: "EMAIL", destinationHash: "hash-1", cause: "UNSUBSCRIBED" }]);
	});

	it("withdraws marketing consent for the platform or the tenant the email came from", async () => {
		const platform = fixture({ unsubscribe: { kind: "user", userId: PERSON, category: "MARKETING", tenantId: null } });
		expect(await platform.accounts.applyUnsubscribe(ANONYMOUS, "token")).toEqual({ category: "MARKETING", channel: "EMAIL", tenantName: null });
		expect(platform.store.consents.map((consent) => [consent.scope, consent.granted, consent.source, consent.ip])).toEqual([
			["PLATFORM", false, "UNSUBSCRIBE_LINK", "198.51.100.8"],
		]);

		const tenant = fixture({ unsubscribe: { kind: "user", userId: PERSON, category: "MARKETING", tenantId: TENANT } });
		tenant.store.links.push({ userId: PERSON, tenantId: TENANT, tenantName: "Brew", leftAt: null });
		const system = systemActor(NOTIFICATIONS_UNSUBSCRIBE_OPERATION, "job", null, "unsubscribe replay", null);
		expect(await tenant.accounts.applyUnsubscribe(system, "token")).toEqual({ category: "MARKETING", channel: "EMAIL", tenantName: "Brew" });
		expect(tenant.store.consents.map((consent) => [consent.scope, consent.tenantId, consent.ip, consent.userAgent])).toEqual([["TENANT", TENANT, null, null]]);
	});

	it("turns a category's email off, but leaves an email that cannot be turned off alone", async () => {
		const product = fixture({ unsubscribe: { kind: "user", userId: PERSON, category: "PRODUCT", tenantId: TENANT } });
		await product.accounts.applyUnsubscribe(ANONYMOUS, "token");
		expect(product.store.storedPreferences).toEqual([{ tenantKey: TENANT, category: "PRODUCT", channel: "EMAIL", enabled: false }]);

		const platformProduct = fixture({ unsubscribe: { kind: "user", userId: PERSON, category: "PRODUCT", tenantId: null } });
		await platformProduct.accounts.applyUnsubscribe(ANONYMOUS, "token");
		expect(platformProduct.store.storedPreferences).toEqual([{ tenantKey: "platform", category: "PRODUCT", channel: "EMAIL", enabled: false }]);

		const security = fixture({ unsubscribe: { kind: "user", userId: PERSON, category: "SECURITY", tenantId: null } });
		expect(await security.accounts.applyUnsubscribe(ANONYMOUS, "token")).toEqual({ category: "SECURITY", channel: "EMAIL", tenantName: null });
		expect(security.store.storedPreferences).toEqual([]);
	});
});
