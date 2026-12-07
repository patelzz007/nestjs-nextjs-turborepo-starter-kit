import { VendorApi, withJsonBody, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";

import { FCM_BASE_URL } from "./fcm-options";
import { FcmSentSchema, type FcmMessage, type FcmSent } from "./fcm-schemas";
import type { GoogleAccessTokens } from "./google-access-tokens";

/** An FCM program: it needs the HTTP client the kit's layer provides, and fails with a vendor error. */
export type FcmProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/**
 * FCM HTTP v1 as an Effect program (decision E1). The v1 API has one operation — send a message — and the kit covers
 * every documented field of it (token, installation ID, topic or condition; Android, APNs and web push options).
 *
 * **How to use:** `client.run((api) => api.send({ token, notification: { title, body } }))` ({@link FcmClient}).
 * **Where to use:** anything that sends through FCM; `FcmPushSender` is built on it.
 * **Design:** Inheritance — sending, policy and parsing come from `VendorApi`; DIP — the access tokens are injected,
 * and the HTTP client comes from context.
 */
export class FcmApi extends VendorApi {
	private readonly _sendUrl: string;

	/**
	 * Keeps the policy, the project and the token source.
	 *
	 * **How to use:** `new FcmApi(policy, projectId, tokens)`.
	 * **Where to use:** {@link FcmClient} builds it.
	 * **Design:** DIP — the token source is injected.
	 */
	public constructor(
		policy: VendorCallOptions,
		projectId: string,
		private readonly _tokens: GoogleAccessTokens,
	) {
		super("fcm", policy);
		this._sendUrl = `${FCM_BASE_URL}/projects/${encodeURIComponent(projectId)}/messages:send`;
	}

	/**
	 * Sends one message. `POST /v1/projects/{project}/messages:send`; `validateOnly` checks it without delivering.
	 *
	 * **How to use:** `api.send({ fid, notification: { title, body }, android: { priority: "HIGH" } })`.
	 * **Where to use:** every FCM send.
	 * **Design:** SRP — authorises and shapes one request.
	 */
	public send(message: FcmMessage, validateOnly = false): FcmProgram<FcmSent> {
		return this._tokens
			.accessToken()
			.pipe(
				Effect.flatMap((token: string) =>
					this.json(
						"send",
						HttpClientRequest.setHeader(
							withJsonBody(HttpClientRequest.post(this._sendUrl), { message, ...(validateOnly ? { validate_only: true } : {}) }),
							"authorization",
							`Bearer ${token}`,
						),
						FcmSentSchema,
					),
				),
			);
	}
}
