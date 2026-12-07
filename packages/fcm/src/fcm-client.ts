import { forVendor, vendorHttpClientLayer, VendorFacade } from "@kit/effect";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import { FcmApi } from "./fcm-api";
import { fcmEndpoint, FcmOptionsSchema, serviceAccountOf, type FcmOptionsInput } from "./fcm-options";
import { GoogleAccessTokens } from "./google-access-tokens";

/**
 * The Promise face of the FCM kit: {@link FcmApi} through `run`, one connection pool and one cached access token per
 * instance. The service account is validated here (a malformed key file is refused at start-up); the kit never reads
 * `process.env` and never uses the Firebase Admin SDK.
 *
 * **How to use:** `const fcm = new FcmClient({ serviceAccountJson });` `await fcm.run((api) => api.send(message));`
 * and `await fcm.dispose()` on shutdown. Pass a transport (`scriptedHttpClient(…).layer`) to replace Node's client,
 * and a clock to control token renewal in tests.
 * **Where to use:** product code in the Promise world; `FcmPushSender` sends through it.
 * **Design:** Inheritance — running and disposal come from `VendorFacade`; DIP — transport and clock are injectable;
 * Encapsulation — the private key stays inside the token source.
 */
export class FcmClient extends VendorFacade<FcmApi> {
	/** The Firebase project messages are sent in. */
	public readonly projectId: string;

	/**
	 * Validates the options and builds the API, its token source and its HTTP layer.
	 *
	 * **How to use:** `new FcmClient(options)`, `new FcmClient(options, transport)` or `new FcmClient(options, transport, clock)`.
	 * **Where to use:** once per Firebase project.
	 * **Design:** DIP — the transport defaults to the production client; the clock to `Date.now`.
	 */
	public constructor(input: FcmOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null, now: () => number = Date.now) {
		const options = FcmOptionsSchema.parse(input);
		const account = serviceAccountOf(options.serviceAccountJson);
		const endpoint = fcmEndpoint();
		super(
			new FcmApi(options, account.project_id, new GoogleAccessTokens(options, account, now)),
			transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint),
		);
		this.projectId = account.project_id;
	}
}
