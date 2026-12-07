import { forVendor, vendorHttpClientLayer, VendorFacade } from "@kit/effect";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import { BillplzApi } from "./billplz-api";
import { billplzEndpoint, BillplzOptionsSchema, type BillplzOptions, type BillplzOptionsInput } from "./billplz-options";

/**
 * The Promise face of the Billplz kit: every {@link BillplzApi} operation through `run`, one connection pool per
 * instance. Options are validated here (a blank key is refused at start-up); the kit never reads `process.env`.
 *
 * **How to use:** `const billplz = new BillplzClient({ apiKey, collectionId, xSignatureKey, sandbox: true });`
 * `await billplz.run((api) => api.listFpxBanks());` and `await billplz.dispose()` on shutdown.
 * **Where to use:** product code in the Promise world; Effect code may use `client.api` directly.
 * **Design:** Inheritance — running and disposal come from `VendorFacade` (DRY); DIP — the transport is injectable.
 */
export class BillplzClient extends VendorFacade<BillplzApi> {
	/** The parsed options (collection and X Signature key included). */
	public readonly options: BillplzOptions;

	/**
	 * Validates the options and builds the API and its HTTP layer.
	 *
	 * **How to use:** `new BillplzClient(options)` or `new BillplzClient(options, transport)`.
	 * **Where to use:** once per configured Billplz account.
	 * **Design:** DIP — the transport defaults to the production client and can be replaced.
	 */
	public constructor(input: BillplzOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const options = BillplzOptionsSchema.parse(input);
		const endpoint = billplzEndpoint(options);
		super(new BillplzApi(options), transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint));
		this.options = options;
	}
}
