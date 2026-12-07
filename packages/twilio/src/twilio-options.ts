import { VendorCallOptionsSchema, type VendorEndpoint } from "@kit/effect";
import { z } from "zod";

// Twilio (https://www.twilio.com/docs/messaging/api, read 2026-12-04). Each product lives on its own host, so the kit's
// endpoint has no base URL and every operation names its full URL; every call carries HTTP Basic auth (the Account
// SID and the Auth Token, or an API key SID and secret). Bodies are form-encoded; answers are JSON.

/** The core REST API (messages and their media), with its version. */
export const TWILIO_API_BASE_URL = "https://api.twilio.com/2010-04-01";
/** The Messaging API (Messaging Services and their senders). */
export const TWILIO_MESSAGING_BASE_URL = "https://messaging.twilio.com/v1";
/** The Lookup API (phone number intelligence). */
export const TWILIO_LOOKUPS_BASE_URL = "https://lookups.twilio.com/v2";

/**
 * What the kit needs: the account, the credentials (the Auth Token, or an API key's SID and secret) and the call
 * policy (time limit, retries; defaults from `@kit/effect`). A message create is not idempotent at Twilio: a product
 * that retries its own sends should set `retry.attempts` to 0.
 */
export const TwilioOptionsSchema = VendorCallOptionsSchema.extend({
	accountSid: z.string().min(1),
	authToken: z.string().min(1),
	/** An API key's SID: when set, it authenticates with `authToken` as the key's secret. */
	apiKeySid: z.string().min(1).optional(),
});
export type TwilioOptions = z.output<typeof TwilioOptionsSchema>;
export type TwilioOptionsInput = z.input<typeof TwilioOptionsSchema>;

/**
 * The fixed headers every Twilio call is sent with (HTTP Basic auth), and no base URL (operations name their host).
 *
 * **How to use:** `forVendor(transport, twilioEndpoint(options))`.
 * **Where to use:** building the kit's HTTP layer ({@link TwilioClient} does it).
 * **Design:** SRP — authentication in one place; the API class never sees the credentials.
 */
export function twilioEndpoint(options: TwilioOptions): VendorEndpoint {
	const user = options.apiKeySid ?? options.accountSid;
	return { baseUrl: "", headers: { authorization: `Basic ${Buffer.from(`${user}:${options.authToken}`).toString("base64")}`, accept: "application/json" } };
}
