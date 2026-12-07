import { forVendor, vendorHttpClientLayer, VendorFacade } from "@kit/effect";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import { HitpayApi } from "./hitpay-api";
import { hitpayEndpoint, HitpayOptionsSchema, type HitpayOptions, type HitpayOptionsInput } from "./hitpay-options";

/**
 * The Promise face of the HitPay kit: every {@link HitpayApi} operation through `run`, one connection pool per
 * instance. Options are validated here (a blank key is refused at start-up); the kit never reads `process.env`.
 *
 * **How to use:** `const hitpay = new HitpayClient({ apiKey, salt, sandbox: true });`
 * `await hitpay.run((api) => api.getPaymentRequest(id));` and `await hitpay.dispose()` on shutdown. Pass a transport
 * (`scriptedHttpClient(…).layer`, `fetchLikeHttpClient(fn)`) to replace Node's undici client.
 * **Where to use:** product code in the Promise world (a Nest provider); Effect code may use `client.api` directly.
 * **Design:** Inheritance — the running and disposal come from `VendorFacade` (DRY); DIP — the transport is
 * injectable; Encapsulation — the parsed options are kept private and read through {@link HitpayClient.options}.
 */
export class HitpayClient extends VendorFacade<HitpayApi> {
	/** The parsed options (salt included, for the webhook verifier). */
	public readonly options: HitpayOptions;

	/**
	 * Validates the options and builds the API and its HTTP layer.
	 *
	 * **How to use:** `new HitpayClient(options)` or `new HitpayClient(options, transport)`.
	 * **Where to use:** once per configured HitPay account.
	 * **Design:** DIP — the transport defaults to the production client and can be replaced.
	 */
	public constructor(input: HitpayOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const options = HitpayOptionsSchema.parse(input);
		const endpoint = hitpayEndpoint(options);
		super(new HitpayApi(options), transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint));
		this.options = options;
	}
}
