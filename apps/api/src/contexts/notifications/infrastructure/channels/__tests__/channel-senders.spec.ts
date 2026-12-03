import { generateKeyPairSync, verify } from "node:crypto";
import { connect, constants, createServer, type ClientHttp2Session, type Http2Server, type IncomingHttpHeaders, type ServerHttp2Stream } from "node:http2";

import { deleteApp } from "firebase-admin/app";
import type { Message } from "firebase-admin/messaging";
import { afterAll, afterEach, beforeAll, describe, expect, it, onTestFinished, vi, type Mock } from "vitest";
import { z } from "zod";

import type { PushMessage, SilentSyncMessage } from "../../../application/ports/channel-senders.port";
import { EmailTransport, type EmailDeliveryReceipt, type OutboundEmail } from "../../adapters/transports/email-transport";
import { APNS_TOKEN_LIFETIME_MS, ApnsPushSender, type ApnsSettings } from "../apns-push.sender";
import { fcmMessagingFor, FcmPushSender } from "../fcm-push.sender";
import { DisabledPushSender, MAILPIT_PUSH_DOMAIN, MailpitPushSender, NativePushSender } from "../push-senders";
import { DisabledSmsSender, MAILPIT_SMS_DOMAIN, MailpitSmsSender, TwilioSmsSender } from "../sms-senders";

const MESSAGE: PushMessage = {
	deliveryId: "0193f2c4-0000-7000-8000-0000000000f1",
	deviceId: "0193f2c4-0000-7000-8000-0000000000d1",
	platform: "IOS",
	token: "device-token",
	installationId: null,
	title: "Claimed",
	body: "You claimed a coffee",
	category: "TRANSACTIONAL",
	occurredAt: 1_800_000_000_000,
	data: { link: "/wallet" },
	collapseKey: null,
	badge: null,
	imageUrl: null,
};
const SILENT: SilentSyncMessage = { platform: "IOS", token: "device-token", installationId: null, deviceId: MESSAGE.deviceId, badge: 2 };

/** A transport that records each email, or refuses with the given value. */
class RecordingTransport extends EmailTransport {
	public readonly provider = "mailpit";
	public readonly sent: OutboundEmail[] = [];

	public constructor(private readonly refusal: Error | null = null) {
		super();
	}

	public deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		this.sent.push(email);
		if (this.refusal !== null) {
			return Promise.reject(this.refusal);
		}
		return Promise.resolve({ providerMessageId: "mailpit-1", resendId: null });
	}
}

describe("ApnsPushSender", () => {
	const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
	const pem = privateKey.export({ format: "pem", type: "pkcs8" });
	// The key as an environment variable holds it: its line breaks written as `\n`.
	const settings: ApnsSettings = { keyId: "KEY123", teamId: "TEAM123", bundleId: "com.example.app", privateKey: pem.replace(/\n/gu, "\\n"), environment: "sandbox" };
	let server: Http2Server;
	let port = 0;
	let respond: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => void = () => undefined;
	const sessions: ClientHttp2Session[] = [];
	let latest: ClientHttp2Session | undefined;
	const authorities: string[] = [];
	const local = (authority: string): ClientHttp2Session => {
		authorities.push(authority);
		const session = connect(`http://127.0.0.1:${String(port)}`);
		sessions.push(session);
		latest = session;
		return session;
	};

	beforeAll(async () => {
		server = createServer();
		server.on("stream", (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => {
			respond(stream, headers);
		});
		await new Promise<void>((resolve) => {
			server.listen(0, "127.0.0.1", resolve);
		});
		port = z.object({ port: z.number() }).parse(server.address()).port;
	});

	afterAll(async () => {
		for (const session of sessions) {
			session.destroy();
		}
		await new Promise<void>((resolve) => {
			server.close(() => {
				resolve();
			});
		});
	});

	function answer(status: number, body: string): void {
		respond = (stream): void => {
			stream.respond({ [constants.HTTP2_HEADER_STATUS]: status });
			stream.end(body);
		};
	}

	it("signs an ES256 provider token, reusing it until it is 50 minutes old", () => {
		let now = 1_800_000_000_000;
		const sender = new ApnsPushSender(settings, () => now, local);

		const first = sender.providerToken();
		now += APNS_TOKEN_LIFETIME_MS - 1;
		const reused = sender.providerToken();
		now += 1;
		const renewed = sender.providerToken();

		expect(reused).toBe(first);
		expect(renewed).not.toBe(first);
		const [header = "", claims = "", signature = ""] = first.split(".");
		expect(z.object({ alg: z.string(), kid: z.string() }).parse(JSON.parse(Buffer.from(header, "base64url").toString()))).toEqual({ alg: "ES256", kid: "KEY123" });
		expect(z.object({ iss: z.string(), iat: z.number() }).parse(JSON.parse(Buffer.from(claims, "base64url").toString()))).toEqual({ iss: "TEAM123", iat: 1_800_000_000 });
		expect(verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
	});

	it("posts an alert to the device's path with its topic and collapse id, reusing the session", async () => {
		const seen: IncomingHttpHeaders[] = [];
		respond = (stream, headers): void => {
			seen.push(headers);
			stream.respond({ [constants.HTTP2_HEADER_STATUS]: 200 });
			stream.end();
		};
		const sender = new ApnsPushSender(settings, Date.now, local);

		await expect(sender.send({ ...MESSAGE, collapseKey: "claims" })).resolves.toEqual({ kind: "sent", providerMessageId: "apns" });
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "sent", providerMessageId: "apns" });
		await expect(sender.sendSilentSync("device-token", 3)).resolves.toMatchObject({ kind: "sent" });

		expect(authorities).toContain("https://api.sandbox.push.apple.com");
		expect(seen).toMatchObject([
			{ ":path": "/3/device/device-token", "apns-topic": "com.example.app", "apns-push-type": "alert", "apns-collapse-id": "claims" },
			{ "apns-push-type": "alert" },
			{ "apns-push-type": "background", "apns-priority": "5" },
		]);
		const [, second] = seen;
		expect(second).not.toHaveProperty("apns-collapse-id");
	});

	it("reads APNs' answer: a dead token, a refusal worth retrying, and one that is not", async () => {
		const sender = new ApnsPushSender({ ...settings, environment: "production" }, Date.now, local);

		answer(410, "");
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "invalid-destination", error: "HTTP 410" });
		answer(400, JSON.stringify({ reason: "BadDeviceToken" }));
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "invalid-destination", error: "BadDeviceToken" });
		answer(429, JSON.stringify({ reason: "TooManyRequests" }));
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "failed", retryable: true, error: "TooManyRequests" });
		answer(503, "");
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "failed", retryable: true, error: "HTTP 503" });
		answer(400, JSON.stringify({ reason: "PayloadEmpty" }));
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "failed", retryable: false, error: "PayloadEmpty" });
		expect(authorities).toContain("https://api.push.apple.com");
	});

	it("opens a new session after the old one closed or failed, and retries a stream that broke", async () => {
		answer(200, "");
		const sender = new ApnsPushSender(settings, Date.now, local);
		await sender.send(MESSAGE);
		const opened = sessions.length;

		latest?.close();
		await sender.send(MESSAGE);
		latest?.emit("error", new Error("GOAWAY"));
		await sender.send(MESSAGE);
		respond = (stream): void => {
			// The server's side of the broken stream reports it too; only the client's report is under test.
			stream.on("error", (): void => undefined);
			stream.close(constants.NGHTTP2_INTERNAL_ERROR);
		};

		await expect(sender.send(MESSAGE)).resolves.toMatchObject({ kind: "failed", retryable: true });
		expect(sessions.length).toBe(opened + 2);
	});
});

describe("FcmPushSender", () => {
	const send = vi.fn<(message: Message) => Promise<string>>();
	const sender = new FcmPushSender({ send });

	afterEach(() => {
		send.mockReset();
	});

	it("sends by installation ID, falling back to the token for an unknown ID", async () => {
		send.mockRejectedValueOnce({ code: "messaging/installation-id-not-registered", message: "unknown" }).mockResolvedValueOnce("msg-1");

		await expect(sender.send({ ...MESSAGE, platform: "ANDROID", installationId: "fid-1" })).resolves.toEqual({ kind: "sent", providerMessageId: "msg-1" });
		expect(send.mock.calls.map(([message]) => ("fid" in message ? "fid" : "token" in message ? "token" : "other"))).toEqual(["fid", "token"]);
	});

	it("sends a silent sync with the badge as data", async () => {
		send.mockResolvedValue("msg-2");

		await expect(sender.sendSilentSync({ token: "device-token", installationId: null }, 5)).resolves.toEqual({ kind: "sent", providerMessageId: "msg-2" });
		expect(send).toHaveBeenCalledWith({ token: "device-token", data: { kind: "sync", badge: "5" }, android: { priority: "normal" } });
	});

	it("reads FCM's refusals: a dead token, a retryable one, a final one and an unexpected failure", async () => {
		send
			.mockRejectedValueOnce({ code: "messaging/registration-token-not-registered", message: "gone" })
			.mockRejectedValueOnce({ code: "messaging/server-unavailable", message: "later" })
			.mockRejectedValueOnce({ code: "messaging/payload-size-limit-exceeded", message: "too big" })
			.mockRejectedValueOnce(new Error("socket hang up"));

		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "invalid-destination", error: "messaging/registration-token-not-registered" });
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "failed", retryable: true, error: "messaging/server-unavailable: later" });
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "failed", retryable: false, error: "messaging/payload-size-limit-exceeded: too big" });
		await expect(sender.send(MESSAGE)).resolves.toEqual({ kind: "failed", retryable: true, error: "socket hang up" });
	});

	it("builds one named messaging app per process from the service account", () => {
		const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
		const account = JSON.stringify({
			project_id: "demo-project",
			client_email: "fcm@demo-project.iam.gserviceaccount.com",
			private_key: privateKey.export({ format: "pem", type: "pkcs8" }),
		});

		const first = fcmMessagingFor(account);
		// firebase-admin keeps its apps per process: the app goes with the test, so a spec sharing this worker's
		// modules (the `shared` project) never finds it left behind.
		onTestFinished(async (): Promise<void> => deleteApp(first.app));

		expect(fcmMessagingFor(account).app).toBe(first.app);
		expect(first.app.name).toBe("notifications-fcm");
	});
});

describe("push senders", () => {
	it("records nothing as sent while push is off", async () => {
		const disabled = new DisabledPushSender();

		await expect(disabled.send()).resolves.toEqual({ kind: "disabled" });
		await expect(disabled.sendSilentSync()).resolves.toEqual({ kind: "disabled" });
		expect([disabled.provider, disabled.live]).toEqual(["none", false]);
	});

	it("sends Android through FCM and iOS through APNs, and neither without credentials", async () => {
		const fcm = new FcmPushSender({ send: (): Promise<string> => Promise.resolve("fcm-1") });
		const apns = new ApnsPushSender({ keyId: "k", teamId: "t", bundleId: "b", privateKey: "p", environment: "sandbox" });
		const apnsSend = vi.spyOn(apns, "send").mockResolvedValue({ kind: "sent", providerMessageId: "apns" });
		const apnsSync = vi.spyOn(apns, "sendSilentSync").mockResolvedValue({ kind: "sent", providerMessageId: "apns" });
		const native = new NativePushSender(fcm, apns);
		const none = new NativePushSender(null, null);

		await expect(native.send({ ...MESSAGE, platform: "ANDROID" })).resolves.toEqual({ kind: "sent", providerMessageId: "fcm-1" });
		await expect(native.send(MESSAGE)).resolves.toEqual({ kind: "sent", providerMessageId: "apns" });
		await expect(native.sendSilentSync({ ...SILENT, platform: "ANDROID" })).resolves.toEqual({ kind: "sent", providerMessageId: "fcm-1" });
		await expect(native.sendSilentSync(SILENT)).resolves.toEqual({ kind: "sent", providerMessageId: "apns" });
		await expect(none.send({ ...MESSAGE, platform: "ANDROID" })).resolves.toEqual({ kind: "disabled" });
		await expect(none.send(MESSAGE)).resolves.toEqual({ kind: "disabled" });
		await expect(none.sendSilentSync({ ...SILENT, platform: "ANDROID" })).resolves.toEqual({ kind: "disabled" });
		await expect(none.sendSilentSync(SILENT)).resolves.toEqual({ kind: "disabled" });
		expect(apnsSend).toHaveBeenCalledTimes(1);
		expect(apnsSync).toHaveBeenCalledWith("device-token", 2);
	});

	it("drops a push into Mailpit with its data, badge and picture", async () => {
		const transport = new RecordingTransport();
		const mailpit = new MailpitPushSender(transport, "noreply@example.com");

		await expect(mailpit.send({ ...MESSAGE, badge: 3, imageUrl: "https://cdn.example.com/a.png" })).resolves.toEqual({ kind: "sent", providerMessageId: "mailpit-1" });
		await mailpit.send(MESSAGE);

		expect(transport.sent.map((email) => email.to)).toEqual([`${MESSAGE.deviceId}@${MAILPIT_PUSH_DOMAIN}`, `${MESSAGE.deviceId}@${MAILPIT_PUSH_DOMAIN}`]);
		expect(transport.sent.map((email) => email.text)).toEqual([
			"You claimed a coffee\n\ncategory: TRANSACTIONAL\nlink: /wallet\nbadge: 3\nimage: https://cdn.example.com/a.png",
			"You claimed a coffee\n\ncategory: TRANSACTIONAL\nlink: /wallet",
		]);
		await expect(mailpit.sendSilentSync()).resolves.toEqual({ kind: "sent", providerMessageId: "mailpit-silent" });
	});

	it("reports a Mailpit refusal as retryable", async () => {
		await expect(new MailpitPushSender(new RecordingTransport(new Error("down")), "noreply@example.com").send(MESSAGE)).resolves.toEqual({
			kind: "failed",
			retryable: true,
			error: "down",
		});
	});
});

describe("SMS senders", () => {
	const SMS = { deliveryId: "d-1", to: "+60123456789", text: "Your code is 123456" };

	it("records nothing as sent while SMS is off", async () => {
		await expect(new DisabledSmsSender().send()).resolves.toEqual({ kind: "disabled" });
	});

	it("drops an SMS into Mailpit under its number, and reports a refusal as retryable", async () => {
		const transport = new RecordingTransport();

		await expect(new MailpitSmsSender(transport, "noreply@example.com").send(SMS)).resolves.toEqual({ kind: "sent", providerMessageId: "mailpit-1" });
		await expect(new MailpitSmsSender(new RecordingTransport(new Error("down")), "noreply@example.com").send(SMS)).resolves.toMatchObject({ error: "down" });
		expect(transport.sent.map((email) => [email.to, email.subject])).toEqual([[`+60123456789@${MAILPIT_SMS_DOMAIN}`, "[sms] Your code is 123456"]]);
	});

	describe("TwilioSmsSender", () => {
		const settings = { accountSid: "AC1", authToken: "secret", messagingServiceSid: "MG1", statusCallbackUrl: "https://api.example.com/webhooks/twilio/status" };
		const reply = (status: number, body: string): Mock<typeof fetch> => vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status }));

		it("posts through the messaging service with a status callback", async () => {
			const fetcher = reply(201, JSON.stringify({ sid: "SM1" }));

			await expect(new TwilioSmsSender(settings, fetcher).send(SMS)).resolves.toEqual({ kind: "sent", providerMessageId: "SM1" });
			const [[url, init] = []] = fetcher.mock.calls;
			expect(url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json");
			expect(init).toMatchObject({ method: "POST", headers: { authorization: `Basic ${Buffer.from("AC1:secret").toString("base64")}` } });
			expect(new URLSearchParams(init?.body instanceof URLSearchParams ? init.body : undefined).get("StatusCallback")).toBe(settings.statusCallbackUrl);
		});

		it("reads Twilio's refusals: a dead number, a retryable one, a final one and an empty reply", async () => {
			await expect(new TwilioSmsSender(settings, reply(400, JSON.stringify({ code: 21211, message: "Invalid To" }))).send(SMS)).resolves.toEqual({
				kind: "invalid-destination",
				error: "21211: Invalid To",
			});
			await expect(new TwilioSmsSender(settings, reply(429, JSON.stringify({ code: 20429, message: "Too many" }))).send(SMS)).resolves.toEqual({
				kind: "failed",
				retryable: true,
				error: "20429: Too many",
			});
			await expect(new TwilioSmsSender(settings, reply(400, JSON.stringify({ code: 21602, message: "Body required" }))).send(SMS)).resolves.toEqual({
				kind: "failed",
				retryable: false,
				error: "21602: Body required",
			});
			await expect(new TwilioSmsSender(settings, reply(502, "")).send(SMS)).resolves.toEqual({ kind: "failed", retryable: true, error: "HTTP 502" });
		});

		it("reports an unreachable Twilio as retryable", async () => {
			await expect(new TwilioSmsSender(settings, vi.fn<typeof fetch>().mockRejectedValue(new Error("ENOTFOUND"))).send(SMS)).resolves.toEqual({
				kind: "failed",
				retryable: true,
				error: "ENOTFOUND",
			});
		});
	});
});
