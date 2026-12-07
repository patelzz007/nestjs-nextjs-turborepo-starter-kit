import { forVendor, vendorHttpClientLayer, VendorFacade } from "@kit/effect";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import { TwilioApi } from "./twilio-api";
import { twilioEndpoint, TwilioOptionsSchema, type TwilioOptionsInput } from "./twilio-options";

/**
 * The Promise face of the Twilio kit: every {@link TwilioApi} operation through `run`, one connection pool per
 * instance. Options are validated here (a blank SID or token is refused at start-up); the kit never reads
 * `process.env`.
 *
 * **How to use:** `const twilio = new TwilioClient({ accountSid, authToken });`
 * `await twilio.run((api) => api.getMessage(sid));` and `await twilio.dispose()` on shutdown. Pass a transport
 * (`scriptedHttpClient(…).layer`, `fetchLikeHttpClient(fn)`) to replace Node's undici client.
 * **Where to use:** product code in the Promise world (a Nest provider); {@link TwilioSmsSender} sends through it.
 * **Design:** Inheritance — the running and disposal come from `VendorFacade` (DRY); DIP — the transport is
 * injectable; Encapsulation — the credentials go into the endpoint's headers and nowhere else.
 */
export class TwilioClient extends VendorFacade<TwilioApi> {
	/**
	 * Validates the options and builds the API and its HTTP layer.
	 *
	 * **How to use:** `new TwilioClient(options)` or `new TwilioClient(options, transport)`.
	 * **Where to use:** once per Twilio account.
	 * **Design:** DIP — the transport defaults to the production client and can be replaced.
	 */
	public constructor(input: TwilioOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const options = TwilioOptionsSchema.parse(input);
		const endpoint = twilioEndpoint(options);
		super(new TwilioApi(options), transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint));
	}
}
