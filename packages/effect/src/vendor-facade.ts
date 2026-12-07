import type { Effect, Layer } from "effect";
import type { HttpClient } from "effect/http";

import { FacadeRuntime } from "./facade-runtime";
import { toVendorCallFailure } from "./vendor-call-failure";
import type { VendorCallError } from "./vendor-errors";

/**
 * The Promise face of one vendor kit: it holds the kit's Effect API (a class whose methods return programs) and one
 * runtime over the vendor's HTTP layer, and runs any of the API's programs as a Promise. A failure rejects with
 * `@kit/effect`'s `VendorCallFailure` (a `DomainError`), or with whatever a caller's own mapping builds.
 *
 * **How to use:** a kit subclasses it — `class HitpayClient extends VendorFacade<HitpayApi>` — and a product calls
 * `await client.run((api) => api.getPaymentRequest(id))`; Effect code uses `client.api` directly instead.
 * **Where to use:** the Promise entry of every vendor kit (payments, email, SMS, push, social sign-in, GitHub).
 * **Design:** Template / Inheritance — the runtime plumbing is written once and each kit only says which API and which
 * layer (DRY); Encapsulation — the runtime is private; DIP — the layer is injected, so tests pass a scripted one.
 *
 * @example
 * const hitpay = new HitpayClient({ apiKey, salt, sandbox: true });
 * const request = await hitpay.run((api) => api.createPaymentRequest({ amount: "10.00", currency: "MYR" }));
 */
export class VendorFacade<TApi> {
	private readonly _runtime: FacadeRuntime<HttpClient.HttpClient>;

	/**
	 * Keeps the API and builds the runtime over the vendor's HTTP layer (built lazily, on the first run).
	 *
	 * **How to use:** `super(new AcmeApi(options), forVendor(transport, endpoint))` from a kit's façade.
	 * **Where to use:** kit façade constructors.
	 * **Design:** DIP — both collaborators are injected.
	 */
	public constructor(
		/** The kit's Effect API, for callers that compose programs themselves. */
		public readonly api: TApi,
		layer: Layer.Layer<HttpClient.HttpClient>,
	) {
		this._runtime = new FacadeRuntime(layer);
	}

	/**
	 * Runs one of the API's programs; a vendor error rejects as a `VendorCallFailure`.
	 *
	 * **How to use:** `await client.run((api) => api.listCharges({ per_page: 50 }))`.
	 * **Where to use:** product code in the Promise world.
	 * **Design:** SRP — picks the program and delegates the running (DRY with {@link VendorFacade.runWith}).
	 */
	public run<TValue>(use: (api: TApi) => Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>): Promise<TValue> {
		return this.runWith(use, toVendorCallFailure);
	}

	/**
	 * Runs one of the API's programs, rejecting with the caller's own error for a failure.
	 *
	 * **How to use:** `await client.runWith((api) => api.getBill(id), paymentGatewayErrorOf("BILLPLZ"))`.
	 * **Where to use:** adapters that promise a port's own error (the payment gateway adapters).
	 * **Design:** OCP — a new error mapping is an argument, not a new method.
	 */
	public runWith<TValue, TError>(use: (api: TApi) => Effect.Effect<TValue, TError, HttpClient.HttpClient>, toFailure: (error: TError) => Error): Promise<TValue> {
		return this._runtime.run(use(this.api), toFailure);
	}

	/**
	 * Releases the HTTP connection pool; later runs fail.
	 *
	 * **How to use:** `await client.dispose()`.
	 * **Where to use:** application shutdown (a Nest provider's `onModuleDestroy`) and the end of a test.
	 * **Design:** Encapsulation — the only way to reach the runtime's lifecycle.
	 */
	public dispose(): Promise<void> {
		return this._runtime.dispose();
	}
}
