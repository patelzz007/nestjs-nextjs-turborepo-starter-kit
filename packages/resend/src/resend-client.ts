import { forVendor, vendorHttpClientLayer, VendorFacade } from "@kit/effect";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import { ResendApi } from "./resend-api";
import { resendEndpoint, ResendOptionsSchema, type ResendOptionsInput } from "./resend-options";

/**
 * The Promise face of the Resend kit: every {@link ResendApi} operation through `run`, one connection pool per
 * instance. Options are validated here (a blank key is refused at start-up); the kit never reads `process.env`.
 *
 * **How to use:** `const resend = new ResendClient({ apiKey });` `await resend.run((api) => api.listDomains());` and
 * `await resend.dispose()` on shutdown. Pass a transport (`scriptedHttpClient(…).layer`, `fetchLikeHttpClient(fn)`) to
 * replace Node's undici client.
 * **Where to use:** product code in the Promise world (a Nest provider); {@link ResendEmailTransport} sends through it.
 * **Design:** Inheritance — the running and disposal come from `VendorFacade` (DRY); DIP — the transport is
 * injectable; Encapsulation — the key goes into the endpoint's headers and is not kept anywhere else.
 */
export class ResendClient extends VendorFacade<ResendApi> {
	/**
	 * Validates the options and builds the API and its HTTP layer.
	 *
	 * **How to use:** `new ResendClient({ apiKey })` or `new ResendClient({ apiKey }, transport)`.
	 * **Where to use:** once per Resend account.
	 * **Design:** DIP — the transport defaults to the production client and can be replaced.
	 */
	public constructor(input: ResendOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const options = ResendOptionsSchema.parse(input);
		const endpoint = resendEndpoint(options);
		super(new ResendApi(options), transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint));
	}
}
