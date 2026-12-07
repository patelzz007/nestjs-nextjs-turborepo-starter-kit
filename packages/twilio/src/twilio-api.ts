import { VendorApi, withQuery, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import type { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";

import { TWILIO_API_BASE_URL, TWILIO_LOOKUPS_BASE_URL, TWILIO_MESSAGING_BASE_URL } from "./twilio-options";
import {
	TwilioLookupSchema,
	TwilioMediaListSchema,
	TwilioMediaSchema,
	TwilioMessageListSchema,
	TwilioMessageSchema,
	TwilioMessagingServiceListSchema,
	TwilioMessagingServiceSchema,
	TwilioServicePhoneNumberListSchema,
	TwilioServicePhoneNumberSchema,
	type TwilioCreateMessage,
	type TwilioList,
	type TwilioLookup,
	type TwilioMedia,
	type TwilioMessage,
	type TwilioMessageQuery,
	type TwilioMessagingService,
	type TwilioMessagingServiceInput,
	type TwilioPageQuery,
	type TwilioServicePhoneNumber,
	type TwilioServicePhoneNumberInput,
	type TwilioUpdateMessage,
} from "./twilio-schemas";

/** A Twilio program: it needs the HTTP client the kit's layer provides, and fails with a vendor error. */
export type TwilioProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/** The vendor name Twilio calls are logged and reported under. */
const VENDOR = "twilio";
const DELETE = HttpClientRequest.make("DELETE");
const { get: GET, post: POST } = HttpClientRequest;

/**
 * A path segment for a SID or a phone number: encoded, so it can never change the path it is sent to.
 *
 * **Design:** SRP — one encoding rule for every operation (DRY).
 */
function segment(id: string): string {
	return encodeURIComponent(id);
}

/**
 * A form-encoded body (Twilio's request format); absent fields are left out, lists repeat their key.
 *
 * **Design:** SRP — the one body encoding of the kit.
 */
function withForm(
	request: HttpClientRequest.HttpClientRequest,
	fields: TwilioCreateMessage | TwilioUpdateMessage | TwilioMessagingServiceInput | TwilioServicePhoneNumberInput,
): HttpClientRequest.HttpClientRequest {
	return HttpClientRequest.bodyUrlParams(request, fields);
}

/**
 * Twilio's messaging side as Effect programs (decision E1): messages (send, read, list, redact or cancel, delete) and
 * their media, Messaging Services and their sender pools, and Lookup. Each runs under the kit's call policy.
 *
 * **How to use:** `client.run((api) => api.createMessage({ To, MessagingServiceSid, Body }))` ({@link TwilioClient}),
 * or `yield* api.lookupPhoneNumber("+60123456789", ["line_type_intelligence"])` in Effect code with the kit's layer.
 * **Where to use:** anything that talks to Twilio Messaging; {@link TwilioSmsSender} is built on it.
 * **Design:** SRP — one method per documented operation, each only shaping its request; Inheritance — sending, policy
 * and parsing come from `VendorApi` (DRY); DIP — needs `HttpClient` from context, never the Twilio SDK.
 */
export class TwilioApi extends VendorApi {
	private readonly _account: string;

	/**
	 * Keeps the call policy and the account the core API's paths name.
	 *
	 * **How to use:** `new TwilioApi(options)`.
	 * **Where to use:** {@link TwilioClient} builds it; Effect code may build its own.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(options: VendorCallOptions & { readonly accountSid: string }) {
		super(VENDOR, options);
		this._account = `${TWILIO_API_BASE_URL}/Accounts/${segment(options.accountSid)}`;
	}

	// ---- Messages ----------------------------------------------------------------------------------------------------

	/**
	 * Sends a message (SMS, MMS, or another channel). `POST /Accounts/{account}/Messages.json`. Not idempotent at Twilio.
	 *
	 * **How to use:** `api.createMessage({ To: "+60123456789", MessagingServiceSid, Body: "Your code is 123456" })`.
	 * **Where to use:** sending; {@link TwilioSmsSender} for the product's SMS channel.
	 * **Design:** SRP — shapes one request.
	 */
	public createMessage(input: TwilioCreateMessage): TwilioProgram<TwilioMessage> {
		return this.json("createMessage", withForm(POST(`${this._account}/Messages.json`), input), TwilioMessageSchema);
	}

	/**
	 * Reads one message. `GET /Accounts/{account}/Messages/{sid}.json`.
	 *
	 * **How to use:** `api.getMessage(sid)`.
	 * **Where to use:** support views, reconciling a missed status callback.
	 * **Design:** SRP — shapes one request.
	 */
	public getMessage(sid: string): TwilioProgram<TwilioMessage> {
		return this.json("getMessage", GET(`${this._account}/Messages/${segment(sid)}.json`), TwilioMessageSchema);
	}

	/**
	 * Lists messages, newest first. `GET /Accounts/{account}/Messages.json`.
	 *
	 * **How to use:** `api.listMessages({ To: "+60123456789", PageSize: 50 })`.
	 * **Where to use:** audits.
	 * **Design:** SRP — shapes one request.
	 */
	public listMessages(query: TwilioMessageQuery = {}): TwilioProgram<TwilioList<TwilioMessage>> {
		return this.json("listMessages", withQuery(GET(`${this._account}/Messages.json`), query), TwilioMessageListSchema);
	}

	/**
	 * Redacts a message's body (`{ Body: "" }`) or cancels a scheduled one (`{ Status: "canceled" }`).
	 * `POST /Accounts/{account}/Messages/{sid}.json`.
	 *
	 * **How to use:** `api.updateMessage(sid, { Body: "" })`.
	 * **Where to use:** erasure requests, withdrawing a scheduled send.
	 * **Design:** SRP — shapes one request.
	 */
	public updateMessage(sid: string, input: TwilioUpdateMessage): TwilioProgram<TwilioMessage> {
		return this.json("updateMessage", withForm(POST(`${this._account}/Messages/${segment(sid)}.json`), input), TwilioMessageSchema);
	}

	/**
	 * Deletes a message from the account's logs. `DELETE /Accounts/{account}/Messages/{sid}.json`.
	 *
	 * **How to use:** `api.deleteMessage(sid)`.
	 * **Where to use:** erasure requests.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteMessage(sid: string): TwilioProgram<void> {
		return this.acknowledged("deleteMessage", DELETE(`${this._account}/Messages/${segment(sid)}.json`));
	}

	/**
	 * Lists an MMS's media files. `GET /Accounts/{account}/Messages/{message}/Media.json`.
	 *
	 * **How to use:** `api.listMessageMedia(messageSid)`.
	 * **Where to use:** reading inbound MMS.
	 * **Design:** SRP — shapes one request.
	 */
	public listMessageMedia(messageSid: string, query: TwilioPageQuery = {}): TwilioProgram<TwilioList<TwilioMedia>> {
		return this.json("listMessageMedia", withQuery(GET(`${this._account}/Messages/${segment(messageSid)}/Media.json`), query), TwilioMediaListSchema);
	}

	/**
	 * Reads one media file's record. `GET /Accounts/{account}/Messages/{message}/Media/{sid}.json`.
	 *
	 * **How to use:** `api.getMessageMedia(messageSid, mediaSid)`.
	 * **Where to use:** reading inbound MMS.
	 * **Design:** SRP — shapes one request.
	 */
	public getMessageMedia(messageSid: string, sid: string): TwilioProgram<TwilioMedia> {
		return this.json("getMessageMedia", GET(`${this._account}/Messages/${segment(messageSid)}/Media/${segment(sid)}.json`), TwilioMediaSchema);
	}

	/**
	 * Deletes one media file. `DELETE /Accounts/{account}/Messages/{message}/Media/{sid}.json`.
	 *
	 * **How to use:** `api.deleteMessageMedia(messageSid, mediaSid)`.
	 * **Where to use:** erasure requests.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteMessageMedia(messageSid: string, sid: string): TwilioProgram<void> {
		return this.acknowledged("deleteMessageMedia", DELETE(`${this._account}/Messages/${segment(messageSid)}/Media/${segment(sid)}.json`));
	}

	// ---- Messaging Services ------------------------------------------------------------------------------------------

	/**
	 * Creates a Messaging Service. `POST /v1/Services` (messaging host).
	 *
	 * **How to use:** `api.createMessagingService({ FriendlyName: "Acme", StatusCallback })`.
	 * **Where to use:** provisioning an environment.
	 * **Design:** SRP — shapes one request.
	 */
	public createMessagingService(input: TwilioMessagingServiceInput): TwilioProgram<TwilioMessagingService> {
		return this.json("createMessagingService", withForm(POST(`${TWILIO_MESSAGING_BASE_URL}/Services`), input), TwilioMessagingServiceSchema);
	}

	/**
	 * Reads one Messaging Service. `GET /v1/Services/{sid}`.
	 *
	 * **How to use:** `api.getMessagingService(sid)`.
	 * **Where to use:** checking an environment's set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public getMessagingService(sid: string): TwilioProgram<TwilioMessagingService> {
		return this.json("getMessagingService", GET(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(sid)}`), TwilioMessagingServiceSchema);
	}

	/**
	 * Lists Messaging Services. `GET /v1/Services`.
	 *
	 * **How to use:** `api.listMessagingServices()`.
	 * **Where to use:** set-up tooling.
	 * **Design:** SRP — shapes one request.
	 */
	public listMessagingServices(query: TwilioPageQuery = {}): TwilioProgram<TwilioList<TwilioMessagingService>> {
		return this.json("listMessagingServices", withQuery(GET(`${TWILIO_MESSAGING_BASE_URL}/Services`), query), TwilioMessagingServiceListSchema);
	}

	/**
	 * Changes a Messaging Service. `POST /v1/Services/{sid}`.
	 *
	 * **How to use:** `api.updateMessagingService(sid, { StatusCallback })`.
	 * **Where to use:** moving an environment's callbacks.
	 * **Design:** SRP — shapes one request.
	 */
	public updateMessagingService(sid: string, input: TwilioMessagingServiceInput): TwilioProgram<TwilioMessagingService> {
		return this.json("updateMessagingService", withForm(POST(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(sid)}`), input), TwilioMessagingServiceSchema);
	}

	/**
	 * Deletes a Messaging Service. `DELETE /v1/Services/{sid}`.
	 *
	 * **How to use:** `api.deleteMessagingService(sid)`.
	 * **Where to use:** tearing an environment down.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteMessagingService(sid: string): TwilioProgram<void> {
		return this.acknowledged("deleteMessagingService", DELETE(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(sid)}`));
	}

	/**
	 * Adds an owned phone number to a service's sender pool. `POST /v1/Services/{service}/PhoneNumbers`.
	 *
	 * **How to use:** `api.addServicePhoneNumber(serviceSid, phoneNumberSid)`.
	 * **Where to use:** provisioning senders.
	 * **Design:** SRP — shapes one request.
	 */
	public addServicePhoneNumber(serviceSid: string, phoneNumberSid: string): TwilioProgram<TwilioServicePhoneNumber> {
		return this.json(
			"addServicePhoneNumber",
			withForm(POST(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(serviceSid)}/PhoneNumbers`), { PhoneNumberSid: phoneNumberSid }),
			TwilioServicePhoneNumberSchema,
		);
	}

	/**
	 * Reads one number of a sender pool. `GET /v1/Services/{service}/PhoneNumbers/{sid}`.
	 *
	 * **How to use:** `api.getServicePhoneNumber(serviceSid, sid)`.
	 * **Where to use:** set-up checks.
	 * **Design:** SRP — shapes one request.
	 */
	public getServicePhoneNumber(serviceSid: string, sid: string): TwilioProgram<TwilioServicePhoneNumber> {
		return this.json(
			"getServicePhoneNumber",
			GET(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(serviceSid)}/PhoneNumbers/${segment(sid)}`),
			TwilioServicePhoneNumberSchema,
		);
	}

	/**
	 * Lists a sender pool's numbers. `GET /v1/Services/{service}/PhoneNumbers`.
	 *
	 * **How to use:** `api.listServicePhoneNumbers(serviceSid)`.
	 * **Where to use:** set-up checks.
	 * **Design:** SRP — shapes one request.
	 */
	public listServicePhoneNumbers(serviceSid: string, query: TwilioPageQuery = {}): TwilioProgram<TwilioList<TwilioServicePhoneNumber>> {
		return this.json(
			"listServicePhoneNumbers",
			withQuery(GET(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(serviceSid)}/PhoneNumbers`), query),
			TwilioServicePhoneNumberListSchema,
		);
	}

	/**
	 * Removes a number from a sender pool (the number stays in the account). `DELETE /v1/Services/{service}/PhoneNumbers/{sid}`.
	 *
	 * **How to use:** `api.removeServicePhoneNumber(serviceSid, sid)`.
	 * **Where to use:** rotating senders.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public removeServicePhoneNumber(serviceSid: string, sid: string): TwilioProgram<void> {
		return this.acknowledged("removeServicePhoneNumber", DELETE(`${TWILIO_MESSAGING_BASE_URL}/Services/${segment(serviceSid)}/PhoneNumbers/${segment(sid)}`));
	}

	// ---- Lookup ------------------------------------------------------------------------------------------------------

	/**
	 * Validates and formats a phone number, with the data packages asked for (`line_type_intelligence`,
	 * `caller_name`, `sms_pumping_risk`, …; some are billed). `GET /v2/PhoneNumbers/{number}` (lookups host).
	 *
	 * **How to use:** `api.lookupPhoneNumber("+60123456789", ["line_type_intelligence"])`.
	 * **Where to use:** checking a number before it is saved (a landline cannot take SMS).
	 * **Design:** SRP — shapes one request.
	 */
	public lookupPhoneNumber(phoneNumber: string, fields: readonly string[] = []): TwilioProgram<TwilioLookup> {
		return this.json(
			"lookupPhoneNumber",
			withQuery(GET(`${TWILIO_LOOKUPS_BASE_URL}/PhoneNumbers/${segment(phoneNumber)}`), { Fields: fields.length === 0 ? undefined : fields.join(",") }),
			TwilioLookupSchema,
		);
	}
}
