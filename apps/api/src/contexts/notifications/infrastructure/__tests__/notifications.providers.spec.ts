import { generateKeyPairSync } from "node:crypto";

import { Logger, type Provider } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CollaboratorRecorder } from "../../../../../e2e/support/controller-harness";
import { createTestApiConfig, createTestTypedConfig, type TestEnv } from "../../../../../e2e/support/test-api-env";
import { TypedConfigService } from "../../../../config/typed-config.service";
import { RequestContextService } from "../../../../platform/infrastructure/context/request-context";
import { LogService } from "@kit/logging";
import { requestLogFieldsSource } from "../../../../platform/infrastructure/logging/logs.module";
import { PUSH_SENDER, SMS_SENDER } from "../../application/ports/channel-senders.port";
import { IN_APP_SIGNAL } from "../../application/ports/in-app-signal.port";
import { NOTIFICATION_QUEUES } from "../../application/ports/notification-queues.port";
import {
	BROADCAST_QUEUE,
	BROADCAST_SERVICE,
	CHANNEL_DELIVERY,
	NOTIFICATION_ACCOUNT,
	NOTIFICATION_ADMIN,
	NOTIFICATION_DISPATCHER,
	NOTIFICATION_RENDER_CONTEXT,
	NOTIFICATIONS_MAINTENANCE,
	UNSUBSCRIBE_LINKS,
} from "../../application/ports/notifications.tokens";
import { PUSH_TOKEN_CIPHER } from "../../application/ports/push-token-cipher.port";
import { BroadcastService } from "../../application/services/broadcast-service";
import { NotificationDispatcher } from "../../application/services/notification-dispatcher";
import { DisabledPushSender, MailpitPushSender, NativePushSender } from "@kit/push";
import { DisabledSmsSender, MailpitSmsSender } from "@kit/sms";
import { TwilioSmsSender } from "@kit/twilio";
import { createPushSender, createSmsSender, notificationProviders } from "../notifications.providers";
import { BullMqBroadcastQueue, InlineBroadcastQueue } from "../queue/broadcast-queues";
import { BullMqNotificationQueues } from "../queue/bullmq-notification-queues";
import { InlineNotificationQueues } from "../queue/inline-notification-queues";

const LOG = new LogService(requestLogFieldsSource(new RequestContextService()));

function config(env: TestEnv): TypedConfigService {
	return createTestTypedConfig(env);
}

async function resolve(providers: Provider[], env: TestEnv = {}): Promise<(token: symbol | string) => object> {
	const recorder = new CollaboratorRecorder();
	const moduleRef = await Test.createTestingModule({
		providers: [...providers, { provide: TypedConfigService, useValue: config(env) }, { provide: LogService, useValue: LOG }],
	})
		.useMocker((): object => recorder.collaborator())
		.compile();
	return (token: symbol | string): object => moduleRef.get(token);
}

describe("createPushSender", () => {
	it("is off, Mailpit, or native per PUSH_PROVIDER", () => {
		const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
		const account = JSON.stringify({
			project_id: "p",
			client_email: "fcm@p.iam.gserviceaccount.com",
			private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
		});

		expect(createPushSender(config({ PUSH_PROVIDER: "none" }), LOG)).toBeInstanceOf(DisabledPushSender);
		expect(createPushSender(config({ PUSH_PROVIDER: "mailpit" }), LOG)).toBeInstanceOf(MailpitPushSender);
		// Native needs at least one platform's credentials (the config refuses neither); each is optional on its own.
		expect(createPushSender(config({ PUSH_PROVIDER: "native", FCM_SERVICE_ACCOUNT_JSON: account }), LOG)).toBeInstanceOf(NativePushSender);
		expect(createPushSender(config({ PUSH_PROVIDER: "native", APNS_KEY_ID: "k", APNS_TEAM_ID: "t", APNS_BUNDLE_ID: "b", APNS_PRIVATE_KEY: "p" }), LOG)).toBeInstanceOf(
			NativePushSender,
		);
	});
});

describe("createSmsSender", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("is off, Mailpit, or Twilio per SMS_PROVIDER, and off when Twilio has no settings", () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);

		expect(createSmsSender(config({ SMS_PROVIDER: "none" }), LOG)).toBeInstanceOf(DisabledSmsSender);
		expect(createSmsSender(config({ SMS_PROVIDER: "mailpit" }), LOG)).toBeInstanceOf(MailpitSmsSender);
		const twilio = createTestApiConfig({ SMS_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_MESSAGING_SERVICE_SID: "MG1" });
		expect(createSmsSender(new TypedConfigService(twilio), LOG)).toBeInstanceOf(TwilioSmsSender);
		// The env schema refuses this pairing; a config built another way still falls back to no SMS rather than crash.
		expect(createSmsSender(new TypedConfigService({ ...twilio, notifications: { ...twilio.notifications, twilio: null } }), LOG)).toBeInstanceOf(DisabledSmsSender);
		expect(warn).toHaveBeenCalledWith("SMS_PROVIDER=twilio without Twilio settings: SMS is off");
	});
});

describe("notificationProviders", () => {
	it("wires every notifications service with the in-process queues without Redis", async () => {
		const get = await resolve(notificationProviders(false, null, null));

		expect(get(NOTIFICATION_QUEUES)).toBeInstanceOf(InlineNotificationQueues);
		expect(get(BROADCAST_QUEUE)).toBeInstanceOf(InlineBroadcastQueue);
		expect(get(BROADCAST_SERVICE)).toBeInstanceOf(BroadcastService);
		expect(get(NOTIFICATION_DISPATCHER)).toBeInstanceOf(NotificationDispatcher);
		for (const token of [
			CHANNEL_DELIVERY,
			NOTIFICATIONS_MAINTENANCE,
			NOTIFICATION_ACCOUNT,
			NOTIFICATION_ADMIN,
			NOTIFICATION_RENDER_CONTEXT,
			UNSUBSCRIBE_LINKS,
			IN_APP_SIGNAL,
			PUSH_TOKEN_CIPHER,
		]) {
			expect(get(token)).toBeDefined();
		}
		expect(get(PUSH_SENDER)).toBeInstanceOf(MailpitPushSender);
		expect(get(SMS_SENDER)).toBeInstanceOf(MailpitSmsSender);
	});

	it("binds the in-process broadcast queue to the service's send, as a system job", async () => {
		const get = await resolve(notificationProviders(false, null, null));
		const queue = get(BROADCAST_QUEUE);
		const service = get(BROADCAST_SERVICE);
		const send = service instanceof BroadcastService ? vi.spyOn(service, "send").mockResolvedValue(undefined) : null;

		if (queue instanceof InlineBroadcastQueue) {
			await queue.start("b-1");
		}
		await new Promise<void>((done) => {
			setImmediate(done);
		});

		expect(send?.mock.calls).toMatchObject([[{ kind: "system", operation: "broadcasts.send", origin: "job" }, "b-1"]]);
	});

	it("uses the BullMQ queues with Redis", async () => {
		const get = await resolve([...notificationProviders(true, BullMqNotificationQueues, BullMqBroadcastQueue), BullMqNotificationQueues, BullMqBroadcastQueue]);

		expect(get(NOTIFICATION_QUEUES)).toBeInstanceOf(BullMqNotificationQueues);
		expect(get(BROADCAST_QUEUE)).toBeInstanceOf(BullMqBroadcastQueue);
	});
});
