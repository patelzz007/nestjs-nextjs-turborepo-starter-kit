import type { ChannelSendResult } from "@kit/core";
import type { VendorCallError } from "@kit/effect";
import { SmsSender, type SmsMessage } from "@kit/sms";
import { Effect } from "effect";

import type { TwilioClient } from "./twilio-client";

/** HTTP 429: Twilio's answer to too many requests. */
const HTTP_TOO_MANY_REQUESTS = 429;

/** Twilio error codes meaning the number will never take an SMS: invalid, unreachable, a landline, opted out. */
export const TWILIO_INVALID_NUMBER_CODES: readonly number[] = [21211, 21214, 21610, 21612, 21614];

/** Where the sender sends from and where Twilio reports delivery. */
export interface TwilioSmsSettings {
	/** The Messaging Service whose sender pool and opt-out handling every SMS goes through. */
	readonly messagingServiceSid: string;
	/** The public URL Twilio posts delivery status to. */
	readonly statusCallbackUrl: string;
}

/**
 * A Twilio refusal's `code` and `message` (`{"code":21211,"message":"Invalid 'To' Phone Number",…}`), when the body
 * still holds them (it may be cut short, so it is searched rather than parsed).
 *
 * **Design:** SRP — one extraction; fresh patterns per call.
 */
function twilioErrorOf(reason: string): { readonly code: number; readonly message: string } | null {
	const code = /"code"\s*:\s*(?<code>\d+)/u.exec(reason)?.groups?.code;
	if (code === undefined) {
		return null;
	}
	const message = /"message"\s*:\s*"(?<message>(?:[^"\\]|\\.)*)"/u.exec(reason)?.groups?.message ?? "";
	return { code: Number(code), message };
}

/**
 * A failed send as a channel outcome: a number Twilio calls unusable is an invalid destination; a rate limit, a 5xx, a
 * timeout or a lost connection may pass on a retry; any other refusal, and an answer the kit cannot read (the message
 * may have been sent), will not.
 *
 * **How to use:** `twilioSendOutcomeOf(error)`.
 * **Where to use:** {@link TwilioSmsSender}; a product sending through `TwilioApi.createMessage` itself.
 * **Design:** SRP — classification only; never retries a send that may have gone out.
 */
export function twilioSendOutcomeOf(error: VendorCallError): ChannelSendResult {
	switch (error._tag) {
		case "VendorRejectedError": {
			const refusal = twilioErrorOf(error.reason);
			if (refusal === null) {
				return { kind: "failed", retryable: false, error: `HTTP ${String(error.status)}` };
			}
			const detail = `${String(refusal.code)}: ${refusal.message}`;
			return TWILIO_INVALID_NUMBER_CODES.includes(refusal.code) ? { kind: "invalid-destination", error: detail } : { kind: "failed", retryable: false, error: detail };
		}
		case "VendorRateLimitedError":
			return { kind: "failed", retryable: true, error: `HTTP ${String(HTTP_TOO_MANY_REQUESTS)}` };
		case "VendorResponseInvalidError":
			return { kind: "failed", retryable: false, error: `Twilio's answer could not be read (${error.reason})` };
		case "VendorServerError":
			return { kind: "failed", retryable: true, error: `HTTP ${String(error.status)}` };
		default:
			return { kind: "failed", retryable: true, error: error._tag };
	}
}

/**
 * The product's SMS channel through Twilio: every message goes through one Messaging Service (its sender pool and
 * opt-out handling) and reports delivery to the product's status callback.
 *
 * **How to use:** `new TwilioSmsSender(new TwilioClient({ accountSid, authToken, retry: { attempts: 0 } }), { messagingServiceSid, statusCallbackUrl })`.
 * **Where to use:** where the product binds `@kit/sms`'s `SmsSender` in a deployed environment.
 * **Design:** Inheritance / LSP — a drop-in `SmsSender`; DIP — sends through an injected {@link TwilioClient}; it
 * never rejects (every failure is an outcome).
 */
export class TwilioSmsSender extends SmsSender {
	public readonly provider: string = "twilio";
	public readonly live: boolean = true;

	/**
	 * Keeps the client and the settings.
	 *
	 * **How to use:** `new TwilioSmsSender(client, settings)`.
	 * **Where to use:** once, where the product binds its SMS sender.
	 * **Design:** DIP — the client is injected.
	 */
	public constructor(
		private readonly _client: TwilioClient,
		private readonly _settings: TwilioSmsSettings,
	) {
		super();
	}

	/**
	 * Sends the SMS; answers `sent` with Twilio's message SID, or the failure's outcome.
	 *
	 * **How to use:** `await sender.send({ deliveryId, to, text })`.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps the message to one create call and the answer to an outcome.
	 */
	public send(message: SmsMessage): Promise<ChannelSendResult> {
		return this._client.run((api) =>
			api
				.createMessage({ To: message.to, MessagingServiceSid: this._settings.messagingServiceSid, Body: message.text, StatusCallback: this._settings.statusCallbackUrl })
				.pipe(
					Effect.match({
						onSuccess: (sent): ChannelSendResult => ({ kind: "sent", providerMessageId: sent.sid }),
						onFailure: twilioSendOutcomeOf,
					}),
				),
		);
	}
}
