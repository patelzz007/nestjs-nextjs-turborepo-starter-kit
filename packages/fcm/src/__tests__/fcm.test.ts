import { generateKeyPairSync, verify } from "node:crypto";

import { VendorRateLimitedError, VendorRejectedError, VendorResponseInvalidError, VendorServerError, VendorTimeoutError } from "@kit/effect";
import { jsonAnswer, scriptedHttpClient, type RecordedRequest, type ScriptedAnswer } from "@kit/effect/testing";
import type { PushMessage } from "@kit/push";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { FCM_BASE_URL, FCM_SCOPE, FcmClient, FcmPushSender, fcmSendOutcomeOf, fcmTargetOf, GOOGLE_TOKEN_URL, serviceAccountOf } from "../index";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ACCOUNT = { project_id: "acme-app", client_email: "push@acme-app.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
const OPTIONS = { serviceAccountJson: JSON.stringify(ACCOUNT), retry: { attempts: 0, baseDelayMs: 1 } };
const SEND_URL = `${FCM_BASE_URL}/projects/acme-app/messages:send`;
const NOW = 1_764_842_400_000;
const TOKEN_ANSWER = jsonAnswer({ access_token: "ya29.token", expires_in: 3600, token_type: "Bearer" });
const SENT = (id: string): ScriptedAnswer => jsonAnswer({ name: `projects/acme-app/messages/${id}` });
const UNREGISTERED = jsonAnswer({ error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }, 404);
const CONTEXT = { vendor: "fcm", operation: "send" };
const JsonObjectSchema = z.record(z.string(), z.json());

const MESSAGE: PushMessage = {
	deliveryId: "d-1",
	deviceId: "dev-1",
	platform: "ANDROID",
	token: "device-token",
	installationId: "fid-1",
	title: "New reward",
	body: "You earned 5 points",
	category: "REWARD",
	occurredAt: NOW,
	data: { path: "/rewards/1" },
	collapseKey: "rewards",
	badge: 3,
	imageUrl: "https://cdn.acme.test/r.png",
};

/** A recorded request's JSON body. */
function jsonBodyOf(request: RecordedRequest | undefined): z.output<typeof JsonObjectSchema> {
	return JsonObjectSchema.parse(JSON.parse(request?.body ?? "{}"));
}

/** A client over a scripted transport, at a clock the test moves. */
function scripted(answers: readonly ScriptedAnswer[], clock: { now: number } = { now: NOW }): { readonly client: FcmClient; readonly requests: readonly RecordedRequest[] } {
	const script = scriptedHttpClient(answers);
	return { client: new FcmClient(OPTIONS, script.layer, () => clock.now), requests: script.requests };
}

describe("FcmApi", () => {
	it("exchanges a signed service-account JWT for a token, then sends with it", async () => {
		const { client, requests } = scripted([TOKEN_ANSWER, SENT("1")]);
		await expect(client.run((api) => api.send({ token: "t", notification: { title: "Hi" } }))).resolves.toStrictEqual({ name: "projects/acme-app/messages/1" });
		const [exchange, send] = requests;
		expect(exchange?.url).toBe(GOOGLE_TOKEN_URL);
		const form = new URLSearchParams(exchange?.body ?? "");
		expect(form.get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
		const [header = "", claims = "", signature = ""] = (form.get("assertion") ?? "").split(".");
		expect(verify("sha256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url"))).toBe(true);
		expect(JsonObjectSchema.parse(JSON.parse(Buffer.from(claims, "base64url").toString()))).toStrictEqual({
			iss: ACCOUNT.client_email,
			scope: FCM_SCOPE,
			aud: GOOGLE_TOKEN_URL,
			iat: NOW / 1000,
			exp: NOW / 1000 + 3600,
		});
		expect({ url: send?.url, auth: send?.headers.authorization, body: jsonBodyOf(send) }).toStrictEqual({
			url: SEND_URL,
			auth: "Bearer ya29.token",
			body: { message: { token: "t", notification: { title: "Hi" } } },
		});
		expect(client.projectId).toBe("acme-app");
	});

	it("reuses the token until five minutes before it expires, and asks to validate only when told", async () => {
		const clock = { now: NOW };
		const { client, requests } = scripted([TOKEN_ANSWER, SENT("1"), SENT("2"), TOKEN_ANSWER, SENT("3")], clock);
		await client.run((api) => api.send({ topic: "news" }));
		clock.now = NOW + 54 * 60_000;
		await client.run((api) => api.send({ topic: "news" }, true));
		clock.now = NOW + 55 * 60_000;
		await client.run((api) => api.send({ topic: "news" }));
		expect(requests.map((request) => request.url)).toStrictEqual([GOOGLE_TOKEN_URL, SEND_URL, SEND_URL, GOOGLE_TOKEN_URL, SEND_URL]);
		const [, , validated] = requests;
		expect(jsonBodyOf(validated)).toStrictEqual({ message: { topic: "news" }, validate_only: true });
	});

	it("covers every operation the API class offers", () => {
		expect(Object.getOwnPropertyNames(Object.getPrototypeOf(new FcmClient(OPTIONS).api)).filter((name) => name !== "constructor")).toStrictEqual(["send"]);
	});

	it("refuses a key file that is not one", () => {
		expect(() => serviceAccountOf("not json")).toThrow();
		expect(() => new FcmClient({ serviceAccountJson: JSON.stringify({ project_id: "p" }) })).toThrow();
	});
});

describe("FcmPushSender", () => {
	it("sends the notification to the installation, on the kind's channel, with its time, badge, picture and data", async () => {
		const { client, requests } = scripted([TOKEN_ANSWER, SENT("1")]);
		const sender = new FcmPushSender(client, { androidChannelIdOf: (category: string): string => `ch-${category.toLowerCase()}` });
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "projects/acme-app/messages/1" });
		const [, send] = requests;
		expect(jsonBodyOf(send)).toStrictEqual({
			message: {
				notification: { title: "New reward", body: "You earned 5 points", image: "https://cdn.acme.test/r.png" },
				data: { path: "/rewards/1", category: "REWARD", imageUrl: "https://cdn.acme.test/r.png" },
				android: { priority: "HIGH", collapse_key: "rewards", notification: { channel_id: "ch-reward", event_time: new Date(NOW).toISOString(), notification_count: 3 } },
				fid: "fid-1",
			},
		});
	});

	it("leaves out what a message does not have, and addresses a device without an installation ID by token", async () => {
		const { client, requests } = scripted([TOKEN_ANSWER, SENT("1")]);
		await new FcmPushSender(client).send({ ...MESSAGE, installationId: null, collapseKey: null, badge: null, imageUrl: null });
		const [, send] = requests;
		expect(jsonBodyOf(send)).toStrictEqual({
			message: {
				notification: { title: "New reward", body: "You earned 5 points" },
				data: { path: "/rewards/1", category: "REWARD" },
				android: { priority: "HIGH", notification: { event_time: new Date(NOW).toISOString() } },
				token: "device-token",
			},
		});
	});

	it("sends by token when FCM does not know the installation ID", async () => {
		const { client, requests } = scripted([TOKEN_ANSWER, UNREGISTERED, SENT("2")]);
		await expect(new FcmPushSender(client).send(MESSAGE)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "projects/acme-app/messages/2" });
		const [, byId, byToken] = requests;
		expect(
			[jsonBodyOf(byId), jsonBodyOf(byToken)].map((body) => z.object({ message: z.object({ fid: z.string().optional(), token: z.string().optional() }) }).parse(body).message),
		).toStrictEqual([{ fid: "fid-1" }, { token: "device-token" }]);
	});

	it("answers an invalid destination when the token is unregistered too, and does not fall back for other failures", async () => {
		const both = scripted([TOKEN_ANSWER, UNREGISTERED, UNREGISTERED]);
		await expect(new FcmPushSender(both.client).send(MESSAGE)).resolves.toStrictEqual({ kind: "invalid-destination", error: "UNREGISTERED" });
		const tokenOnly = scripted([TOKEN_ANSWER, UNREGISTERED]);
		await expect(new FcmPushSender(tokenOnly.client).send({ ...MESSAGE, installationId: null })).resolves.toStrictEqual({
			kind: "invalid-destination",
			error: "UNREGISTERED",
		});
		const broken = scripted([TOKEN_ANSWER, jsonAnswer({ error: { status: "UNAVAILABLE" } }, 503)]);
		await expect(new FcmPushSender(broken.client).send(MESSAGE)).resolves.toStrictEqual({ kind: "failed", retryable: true, error: "HTTP 503" });
		expect(broken.requests).toHaveLength(2);
	});

	it("sends a data-only sync push at normal priority", async () => {
		const { client, requests } = scripted([TOKEN_ANSWER, SENT("3")]);
		await expect(
			new FcmPushSender(client).sendSilentSync({ platform: "ANDROID", token: "device-token", installationId: null, deviceId: "dev-1", badge: 0 }),
		).resolves.toMatchObject({ kind: "sent" });
		const [, send] = requests;
		expect(jsonBodyOf(send)).toStrictEqual({ message: { data: { kind: "sync", badge: "0" }, android: { priority: "NORMAL" }, token: "device-token" } });
	});

	it("addresses by installation ID first", () => {
		expect([fcmTargetOf({ token: "t", installationId: "f" }), fcmTargetOf({ token: "t", installationId: null })]).toStrictEqual([{ fid: "f" }, { token: "t" }]);
	});

	it.each([
		{
			label: "a 400 naming its status",
			error: new VendorRejectedError({ ...CONTEXT, status: 400, reason: '{"error":{"status":"INVALID_ARGUMENT"}}' }),
			outcome: { kind: "invalid-destination", error: "INVALID_ARGUMENT" },
		},
		{
			label: "a sender mismatch",
			error: new VendorRejectedError({ ...CONTEXT, status: 403, reason: '{"details":[{"errorCode":"SENDER_ID_MISMATCH"}]}' }),
			outcome: { kind: "failed", retryable: false, error: "SENDER_ID_MISMATCH" },
		},
		{
			label: "an unnamed refusal",
			error: new VendorRejectedError({ ...CONTEXT, status: 401, reason: "<html>" }),
			outcome: { kind: "failed", retryable: false, error: "HTTP 401" },
		},
		{ label: "a quota", error: new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: null }), outcome: { kind: "failed", retryable: true, error: "QUOTA_EXCEEDED" } },
		{ label: "a server error", error: new VendorServerError({ ...CONTEXT, status: 500 }), outcome: { kind: "failed", retryable: true, error: "HTTP 500" } },
		{
			label: "an unreadable answer",
			error: new VendorResponseInvalidError({ ...CONTEXT, reason: "name: Required" }),
			outcome: { kind: "failed", retryable: false, error: "FCM's answer could not be read (name: Required)" },
		},
		{ label: "a timeout", error: new VendorTimeoutError({ ...CONTEXT, timeoutMs: 1 }), outcome: { kind: "failed", retryable: true, error: "VendorTimeoutError" } },
	])("maps $label to its outcome", ({ error, outcome }) => {
		expect(fcmSendOutcomeOf(error)).toStrictEqual(outcome);
	});
});
