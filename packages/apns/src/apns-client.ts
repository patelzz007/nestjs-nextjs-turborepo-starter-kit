import { createPrivateKey, sign } from "node:crypto";
import { connect, constants, type ClientHttp2Session, type IncomingHttpHeaders, type IncomingHttpStatusHeader } from "node:http2";

import { z } from "zod";

// Apple Push Notification service (https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns,
// read 2026-12-04). APNs speaks HTTP/2 only, so this kit uses Node's `node:http2` session directly (one long-lived
// session per client) rather than the Effect HTTP client. Token auth: an ES256 JWT signed with the team's `.p8` key,
// renewed every 50 minutes (APNs refuses one older than an hour, and one renewed more often than every 20).

/** The two APNs environments. */
export const APNS_HOSTS: Readonly<Record<ApnsEnvironment, string>> = { sandbox: "https://api.sandbox.push.apple.com", production: "https://api.push.apple.com" };
const MS_PER_MINUTE = 60_000;
const MS_PER_SECOND = 1_000;
/** A new provider token every 50 minutes. */
export const APNS_TOKEN_LIFETIME_MS = 50 * MS_PER_MINUTE;

/** Which APNs to send to: development builds use the sandbox. */
export type ApnsEnvironment = "sandbox" | "production";

/** Every push type APNs documents (`apns-push-type`). */
export type ApnsPushType = "alert" | "background" | "location" | "voip" | "complication" | "fileprovider" | "mdm" | "liveactivity" | "pushtotalk" | "widgets" | "controls";

/** A JSON value of a notification payload. */
export type ApnsJson = string | number | boolean | null | readonly ApnsJson[] | { readonly [key: string]: ApnsJson };

/** A notification payload: the `aps` dictionary and the app's own keys. */
export type ApnsPayload = Readonly<Record<string, ApnsJson>>;

/** The team's token-auth key. */
export interface ApnsSettings {
	readonly keyId: string;
	readonly teamId: string;
	/** The `.p8` key in PEM; line breaks may be written as `\n` (as an environment variable holds them). */
	readonly privateKey: string;
	readonly environment: ApnsEnvironment;
}

/** The headers of one push. */
export interface ApnsPushOptions {
	/** The app's bundle ID (with a suffix for some push types, e.g. `.voip`, `.push-type.liveactivity`). */
	readonly topic: string;
	readonly pushType: ApnsPushType;
	/** 10 sends now, 5 when power allows, 1 at the device's convenience. */
	readonly priority?: number;
	/** Notifications with the same id replace each other on the device. */
	readonly collapseId?: string;
	/** Epoch seconds after which APNs stops trying; 0 tries once. */
	readonly expiration?: number;
	/** The UUID APNs reports back for this push (APNs assigns one when absent). */
	readonly apnsId?: string;
}

/** What APNs answered, or that it could not be reached. */
export type ApnsAnswer =
	| { readonly kind: "answered"; readonly status: number; readonly apnsId: string | null; readonly reason: string | null }
	| { readonly kind: "unreachable"; readonly error: string };

/** The body of an APNs refusal. */
const ApnsErrorSchema = z.object({ reason: z.string() });
const JsonSchema = z.json();

/**
 * A value in base64url (JWT encoding).
 *
 * **Design:** SRP — one encoding.
 */
function base64Url(value: Buffer | string): string {
	return Buffer.from(value).toString("base64url");
}

/**
 * The `reason` of an APNs refusal, or null when the body has none (empty, or not JSON — a proxy's page).
 *
 * **Design:** SRP — a tolerant read: an unexpected body never throws inside a stream handler.
 */
function reasonOf(body: string): string | null {
	try {
		const parsed = ApnsErrorSchema.safeParse(JsonSchema.parse(JSON.parse(body)));
		return parsed.success ? parsed.data.reason : null;
	} catch {
		return null;
	}
}

/**
 * The APNs HTTP/2 client: token auth, one session reused across pushes (re-opened after it closes or fails), every
 * push type and header. It never rejects: a stream that broke answers `unreachable`.
 *
 * **How to use:** `const apns = new ApnsClient({ keyId, teamId, privateKey, environment: "production" });`
 * `await apns.push(deviceToken, { topic: bundleId, pushType: "alert" }, { aps: { alert: { title, body } } })`;
 * `apns.close()` on shutdown.
 * **Where to use:** iOS (and macOS, watchOS) push; `ApnsPushSender` is built on it.
 * **Design:** SRP — transport and auth only, no payload rules; DIP — the clock and the session opener are injected
 * (tests point it at a local HTTP/2 server); Encapsulation — the key, the token and the session are private.
 */
export class ApnsClient {
	private _session: ClientHttp2Session | null = null;
	private _token: { readonly value: string; readonly issuedAt: number } | null = null;

	/**
	 * Keeps the settings, the clock and the session opener.
	 *
	 * **How to use:** `new ApnsClient(settings)`, or `new ApnsClient(settings, clock, opener)` in tests.
	 * **Where to use:** once per APNs key.
	 * **Design:** DIP — both collaborators default to the real ones.
	 */
	public constructor(
		private readonly _settings: ApnsSettings,
		private readonly _now: () => number = Date.now,
		private readonly _connectTo: (authority: string) => ClientHttp2Session = connect,
	) {}

	/**
	 * Sends one push to one device token and answers what APNs said.
	 *
	 * **How to use:** `await apns.push(token, { topic, pushType: "background", priority: 5 }, { aps: { "content-available": 1 } })`.
	 * **Where to use:** every APNs send.
	 * **Design:** SRP — one request on the shared session.
	 */
	public push(deviceToken: string, options: ApnsPushOptions, payload: ApnsPayload): Promise<ApnsAnswer> {
		return new Promise<ApnsAnswer>((resolve): void => {
			const request = this.session().request({
				[constants.HTTP2_HEADER_METHOD]: "POST",
				[constants.HTTP2_HEADER_PATH]: `/3/device/${encodeURIComponent(deviceToken)}`,
				authorization: `bearer ${this.providerToken()}`,
				"apns-topic": options.topic,
				"apns-push-type": options.pushType,
				...(options.priority === undefined ? {} : { "apns-priority": String(options.priority) }),
				...(options.collapseId === undefined ? {} : { "apns-collapse-id": options.collapseId }),
				...(options.expiration === undefined ? {} : { "apns-expiration": String(options.expiration) }),
				...(options.apnsId === undefined ? {} : { "apns-id": options.apnsId }),
			});
			let status = 0;
			let apnsId: string | null = null;
			let body = "";
			request.setEncoding("utf8");
			request.on("response", (headers: IncomingHttpHeaders & IncomingHttpStatusHeader): void => {
				status = Number(headers[constants.HTTP2_HEADER_STATUS]);
				apnsId = z.string().safeParse(headers["apns-id"]).data ?? null;
			});
			request.on("data", (chunk: string): void => {
				body += chunk;
			});
			request.on("end", (): void => {
				resolve({ kind: "answered", status, apnsId, reason: reasonOf(body) });
			});
			request.on("error", (error: Error): void => {
				resolve({ kind: "unreachable", error: error.message });
			});
			request.end(JSON.stringify(payload));
		});
	}

	/**
	 * The provider token (an ES256 JWT), reused for {@link APNS_TOKEN_LIFETIME_MS}.
	 *
	 * **How to use:** called by {@link ApnsClient.push}; public for tests and diagnostics.
	 * **Where to use:** the `authorization` header.
	 * **Design:** SRP — signs and caches one token.
	 */
	public providerToken(): string {
		const now = this._now();
		if (this._token !== null && now - this._token.issuedAt < APNS_TOKEN_LIFETIME_MS) {
			return this._token.value;
		}
		const header = base64Url(JSON.stringify({ alg: "ES256", kid: this._settings.keyId }));
		const claims = base64Url(JSON.stringify({ iss: this._settings.teamId, iat: Math.floor(now / MS_PER_SECOND) }));
		const key = createPrivateKey(this._settings.privateKey.replace(/\\n/gu, "\n"));
		const signature = sign("sha256", Buffer.from(`${header}.${claims}`), { key, dsaEncoding: "ieee-p1363" });
		const value = `${header}.${claims}.${base64Url(signature)}`;
		this._token = { value, issuedAt: now };
		return value;
	}

	/**
	 * Closes the session (the next push opens a new one).
	 *
	 * **How to use:** `apns.close()`.
	 * **Where to use:** application shutdown.
	 * **Design:** Encapsulation — the only way to end the session from outside.
	 */
	public close(): void {
		this._session?.close();
		this._session = null;
	}

	/**
	 * The open session, opened (again) when there is none or it closed or failed.
	 *
	 * **Design:** SRP — session lifecycle in one place.
	 */
	private session(): ClientHttp2Session {
		if (this._session === null || this._session.closed || this._session.destroyed) {
			const session = this._connectTo(APNS_HOSTS[this._settings.environment]);
			session.on("error", (): void => {
				if (this._session === session) {
					this._session = null;
				}
			});
			this._session = session;
		}
		return this._session;
	}
}
