import { NodeHttpClient } from "@effect/platform-node";
import { forVendor, vendorHttpClientLayer, VendorFacade } from "@kit/effect";
import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

import { ChipCollectApi } from "./chip-collect-api";
import {
	chipCollectEndpoint,
	ChipOptionsSchema,
	chipSendEndpoint,
	ChipSendOptionsSchema,
	chipSendSignatureHeaders,
	type ChipOptions,
	type ChipOptionsInput,
	type ChipSendOptions,
	type ChipSendOptionsInput,
	type EpochMsClock,
} from "./chip-options";
import { ChipSendApi } from "./chip-send-api";

/**
 * The Promise face of CHIP Collect: every {@link ChipCollectApi} operation through `run`, one connection pool per
 * instance. Options are validated here; the kit never reads `process.env`.
 *
 * **How to use:** `const chip = new ChipClient({ secretKey, brandId, publicKeyPem });`
 * `await chip.run((api) => api.listPaymentMethods({ brand_id: chip.options.brandId, currency: "MYR" }));`
 * **Where to use:** product code in the Promise world; Effect code may use `client.api` directly.
 * **Design:** Inheritance — running and disposal come from `VendorFacade` (DRY); DIP — the transport is injectable.
 */
export class ChipClient extends VendorFacade<ChipCollectApi> {
	/** The parsed options (brand and public key included). */
	public readonly options: ChipOptions;

	/**
	 * Validates the options and builds the API and its HTTP layer.
	 *
	 * **How to use:** `new ChipClient(options)` or `new ChipClient(options, transport)`.
	 * **Where to use:** once per configured CHIP brand.
	 * **Design:** DIP — the transport defaults to the production client and can be replaced.
	 */
	public constructor(input: ChipOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const options = ChipOptionsSchema.parse(input);
		const endpoint = chipCollectEndpoint(options);
		super(new ChipCollectApi(options), transport === null ? vendorHttpClientLayer(endpoint) : forVendor(transport, endpoint));
		this.options = options;
	}
}

/**
 * Adds CHIP Send's `epoch` and `checksum` to every request as it is sent — retries included, so a retried request is
 * never refused for a stale checksum.
 *
 * **Design:** Decorator — wraps any `HttpClient` layer without changing it; SRP — signing only.
 */
function signedSendLayer(base: Layer.Layer<HttpClient.HttpClient>, options: ChipSendOptions, clock: EpochMsClock): Layer.Layer<HttpClient.HttpClient> {
	const signing = Layer.effect(
		HttpClient.HttpClient,
		Effect.gen(function* () {
			const client = yield* HttpClient.HttpClient;
			return HttpClient.mapRequest(client, (request: HttpClientRequest.HttpClientRequest): HttpClientRequest.HttpClientRequest =>
				HttpClientRequest.setHeaders(request, chipSendSignatureHeaders(options.apiKey, options.apiSecret, clock())),
			);
		}),
	);
	return Layer.provide(signing, base);
}

/**
 * The Promise face of CHIP Send (payouts): every {@link ChipSendApi} operation through `run`, each request signed
 * with a fresh `epoch` and `checksum`.
 *
 * **How to use:** `const send = new ChipSendClient({ apiKey, apiSecret, sandbox: true });`
 * `await send.run((api) => api.createSendInstruction({ … }));`
 * **Where to use:** products that pay out with CHIP Send.
 * **Design:** Inheritance — running and disposal from `VendorFacade`; Decorator — signing wraps the transport; DIP — the
 * transport and the clock are injectable (tests pin both).
 */
export class ChipSendClient extends VendorFacade<ChipSendApi> {
	/** The parsed options. */
	public readonly options: ChipSendOptions;

	/**
	 * Validates the options and builds the API and its signed HTTP layer.
	 *
	 * **How to use:** `new ChipSendClient(options)`; tests pass a transport and a fixed clock.
	 * **Where to use:** once per configured CHIP Send account.
	 * **Design:** DIP — transport and clock default to production and can be replaced.
	 */
	public constructor(input: ChipSendOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null, clock: EpochMsClock = Date.now) {
		const options = ChipSendOptionsSchema.parse(input);
		const endpoint = chipSendEndpoint(options);
		super(new ChipSendApi(options), forVendor(signedSendLayer(transport ?? NodeHttpClient.layerUndici, options, clock), endpoint));
		this.options = options;
	}
}
