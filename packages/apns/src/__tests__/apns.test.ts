import { generateKeyPairSync, verify } from "node:crypto";
import { connect, constants, createServer, type ClientHttp2Session, type Http2Server, type IncomingHttpHeaders, type ServerHttp2Stream } from "node:http2";

import type { PushMessage, SilentSyncMessage } from "@kit/push";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { APNS_HOSTS, APNS_TOKEN_LIFETIME_MS, ApnsClient, apnsOutcomeOf, apnsPayloadOf, ApnsPushSender, type ApnsSettings } from "../index";

const MESSAGE: PushMessage = {
	deliveryId: "d-1",
	deviceId: "dev-1",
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
const SILENT: SilentSyncMessage = { platform: "IOS", token: "device-token", installationId: null, deviceId: "dev-1", badge: 2 };
const JsonObjectSchema = z.record(z.string(), z.json());

describe("ApnsClient and ApnsPushSender", () => {
	const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
	// The key as an environment variable holds it: its line breaks written as `\n`.
	const settings: ApnsSettings = {
		keyId: "KEY123",
		teamId: "TEAM123",
		privateKey: privateKey.export({ format: "pem", type: "pkcs8" }).replace(/\n/gu, "\\n"),
		environment: "sandbox",
	};
	let server: Http2Server;
	let port = 0;
	let respond: (stream: ServerHttp2Stream, headers: IncomingHttpHeaders) => void = () => undefined;
	const sessions: ClientHttp2Session[] = [];
	const authorities: string[] = [];
	const local = (authority: string): ClientHttp2Session => {
		authorities.push(authority);
		const session = connect(`http://127.0.0.1:${String(port)}`);
		sessions.push(session);
		return session;
	};
	const answer = (status: number, body: string, headers: Readonly<Record<string, string>> = {}): void => {
		respond = (stream): void => {
			stream.respond({ [constants.HTTP2_HEADER_STATUS]: status, ...headers });
			stream.end(body);
		};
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

	it("signs an ES256 provider token, reusing it until it is 50 minutes old", () => {
		let now = 1_800_000_000_000;
		const client = new ApnsClient(settings, () => now, local);
		const first = client.providerToken();
		now += APNS_TOKEN_LIFETIME_MS - 1;
		const reused = client.providerToken();
		now += 1;
		expect(reused).toBe(first);
		expect(client.providerToken()).not.toBe(first);
		const [header = "", claims = "", signature = ""] = first.split(".");
		expect(JsonObjectSchema.parse(JSON.parse(Buffer.from(header, "base64url").toString()))).toStrictEqual({ alg: "ES256", kid: "KEY123" });
		expect(JsonObjectSchema.parse(JSON.parse(Buffer.from(claims, "base64url").toString()))).toStrictEqual({ iss: "TEAM123", iat: 1_800_000_000 });
		expect(verify("sha256", Buffer.from(`${header}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"))).toBe(true);
	});

	it("posts every header the push sets, reads APNs' id, and reuses the session", async () => {
		const seen: { readonly headers: IncomingHttpHeaders; readonly body: string }[] = [];
		respond = (stream, headers): void => {
			let body = "";
			stream.setEncoding("utf8");
			stream.on("data", (chunk: string): void => {
				body += chunk;
			});
			stream.on("end", (): void => {
				seen.push({ headers, body });
				stream.respond({ [constants.HTTP2_HEADER_STATUS]: 200, "apns-id": "uuid-1" });
				stream.end();
			});
		};
		const client = new ApnsClient(settings, Date.now, local);
		await expect(
			client.push("tok/1", { topic: "com.acme.app", pushType: "liveactivity", priority: 5, collapseId: "c", expiration: 0, apnsId: "uuid-1" }, { aps: {} }),
		).resolves.toStrictEqual({
			kind: "answered",
			status: 200,
			apnsId: "uuid-1",
			reason: null,
		});
		const sender = new ApnsPushSender(client, "com.acme.app");
		await expect(sender.send({ ...MESSAGE, collapseKey: "claims", badge: 4, imageUrl: "https://cdn.acme.test/c.png" })).resolves.toStrictEqual({
			kind: "sent",
			providerMessageId: "uuid-1",
		});
		await expect(sender.sendSilentSync(SILENT)).resolves.toMatchObject({ kind: "sent" });
		expect(authorities).toContain(APNS_HOSTS.sandbox);
		const [custom, alert, background] = seen;
		expect(custom?.headers).toMatchObject({
			":path": "/3/device/tok%2F1",
			"apns-topic": "com.acme.app",
			"apns-push-type": "liveactivity",
			"apns-priority": "5",
			"apns-collapse-id": "c",
			"apns-expiration": "0",
			"apns-id": "uuid-1",
		});
		expect(alert?.headers).toMatchObject({ "apns-push-type": "alert", "apns-priority": "10", "apns-collapse-id": "claims" });
		expect(JsonObjectSchema.parse(JSON.parse(alert?.body ?? "{}"))).toStrictEqual({
			aps: { alert: { title: "Claimed", body: "You claimed a coffee" }, sound: "default", "thread-id": "transactional", badge: 4, "mutable-content": 1 },
			link: "/wallet",
			imageUrl: "https://cdn.acme.test/c.png",
		});
		expect(background?.headers).toMatchObject({ "apns-push-type": "background", "apns-priority": "5" });
		expect(JsonObjectSchema.parse(JSON.parse(background?.body ?? "{}"))).toStrictEqual({ aps: { "content-available": 1, badge: 2 } });
		client.close();
	});

	it("reads APNs' answer: a dead token, a refusal worth retrying, one that is not, and a body that is not JSON", async () => {
		const sender = new ApnsPushSender(new ApnsClient({ ...settings, environment: "production" }, Date.now, local), "com.acme.app");
		answer(410, "");
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "invalid-destination", error: "HTTP 410" });
		answer(400, JSON.stringify({ reason: "BadDeviceToken" }));
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "invalid-destination", error: "BadDeviceToken" });
		answer(429, JSON.stringify({ reason: "TooManyRequests" }));
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "failed", retryable: true, error: "TooManyRequests" });
		answer(503, "<html>Service Unavailable</html>");
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "failed", retryable: true, error: "HTTP 503" });
		answer(400, JSON.stringify({ reason: "PayloadEmpty" }));
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "failed", retryable: false, error: "PayloadEmpty" });
		answer(200, "");
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "apns" });
		expect(authorities).toContain(APNS_HOSTS.production);
	});

	it("opens a new session after the old one closed or failed, and answers a broken stream as retryable", async () => {
		answer(200, "");
		const client = new ApnsClient(settings, Date.now, local);
		const sender = new ApnsPushSender(client, "com.acme.app");
		await sender.send(MESSAGE);
		const opened = sessions.length;
		sessions.at(-1)?.close();
		await sender.send(MESSAGE);
		sessions.at(-1)?.emit("error", new Error("GOAWAY"));
		await sender.send(MESSAGE);
		// An error from a session already replaced changes nothing.
		sessions.at(-2)?.emit("error", new Error("late"));
		respond = (stream): void => {
			// The server's side of the broken stream reports it too; only the client's report is under test.
			stream.on("error", (): void => undefined);
			stream.close(constants.NGHTTP2_INTERNAL_ERROR);
		};
		await expect(sender.send(MESSAGE)).resolves.toMatchObject({ kind: "failed", retryable: true });
		expect(sessions.length).toBe(opened + 2);
		client.close();
		client.close();
	});

	it("sends without a priority when none is given, and reads a JSON refusal without a reason by its status", async () => {
		let priority: string | string[] | undefined = "unset";
		respond = (stream, headers): void => {
			priority = headers["apns-priority"];
			stream.respond({ [constants.HTTP2_HEADER_STATUS]: 403 });
			stream.end(JSON.stringify({ other: 1 }));
		};
		const client = new ApnsClient(settings, Date.now, local);
		await expect(client.push("tok", { topic: "com.acme.app", pushType: "alert" }, { aps: {} })).resolves.toStrictEqual({
			kind: "answered",
			status: 403,
			apnsId: null,
			reason: null,
		});
		expect(priority).toBeUndefined();
		client.close();
	});

	it("maps an unreachable APNs and builds the payload without optional parts", () => {
		expect(apnsOutcomeOf({ kind: "unreachable", error: "ECONNRESET" })).toStrictEqual({ kind: "failed", retryable: true, error: "ECONNRESET" });
		expect(apnsPayloadOf(MESSAGE)).toStrictEqual({
			aps: { alert: { title: "Claimed", body: "You claimed a coffee" }, sound: "default", "thread-id": "transactional" },
			link: "/wallet",
		});
	});
});
