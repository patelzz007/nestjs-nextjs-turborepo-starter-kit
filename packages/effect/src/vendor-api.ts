import type { Effect } from "effect";
import type { HttpClient, HttpClientRequest } from "effect/http";
import type { z } from "zod";

import { sendJson, sendText, sendWithoutBody } from "./send-json";
import type { VendorCallOptions } from "./vendor-call-options";
import type { VendorCallContext, VendorCallError } from "./vendor-errors";
import { withVendorPolicy } from "./vendor-policy";

/**
 * The base of every kit's Effect API class: each operation builds its request and names itself, and this class sends
 * it under the vendor's call policy (time limit, retries) and reads the answer through the operation's Zod schema.
 *
 * **How to use:** `class HitpayApi extends VendorApi { getCharge(id) { return this.json("getCharge", HttpClientRequest.get(`/charges/${id}`), ChargeSchema); } }`,
 * calling `super("hitpay", options)`.
 * **Where to use:** the API class of every vendor kit; its methods are the kit's Effect programs.
 * **Design:** Template Method / Inheritance — the policy and parsing are written once (DRY) and each subclass only
 * describes operations; Encapsulation — the vendor name and policy are private; DIP — needs an `HttpClient` in context,
 * never a concrete client.
 */
export abstract class VendorApi {
	/**
	 * Keeps the vendor's name (for errors and logs) and its call policy.
	 *
	 * **How to use:** `super("billplz", VendorCallOptionsSchema.parse(options))`.
	 * **Where to use:** subclass constructors.
	 * **Design:** DIP — the policy is injected from the kit's options.
	 */
	protected constructor(
		private readonly _vendor: string,
		private readonly _policy: VendorCallOptions,
	) {}

	/**
	 * Sends one request and reads its JSON answer through `schema`, under the call policy.
	 *
	 * **How to use:** `return this.json("createBill", withJsonBody(HttpClientRequest.post("/v3/bills"), input), BillSchema);`.
	 * **Where to use:** subclass operations that answer JSON.
	 * **Design:** SRP — composes `sendJson` and `withVendorPolicy` once for every operation (DRY).
	 */
	protected json<TSchema extends z.ZodType>(
		operation: string,
		request: HttpClientRequest.HttpClientRequest,
		schema: TSchema,
	): Effect.Effect<z.output<TSchema>, VendorCallError, HttpClient.HttpClient> {
		const context = this.contextOf(operation);
		return withVendorPolicy(sendJson(request, schema, context), context, this._policy);
	}

	/**
	 * Sends one request whose answer has nothing worth reading (deletes, acknowledgements), under the call policy.
	 *
	 * **How to use:** `return this.acknowledged("deleteBill", HttpClientRequest.make("DELETE")(`/v3/bills/${id}`));`.
	 * **Where to use:** subclass operations without a meaningful answer.
	 * **Design:** ISP — no schema to pass when there is nothing to read.
	 */
	protected acknowledged(operation: string, request: HttpClientRequest.HttpClientRequest): Effect.Effect<void, VendorCallError, HttpClient.HttpClient> {
		const context = this.contextOf(operation);
		return withVendorPolicy(sendWithoutBody(request, context), context, this._policy);
	}

	/**
	 * Sends one request and yields its answer as text, under the call policy.
	 *
	 * **How to use:** `return this.text("range", HttpClientRequest.get(`/range/${prefix}`));`.
	 * **Where to use:** subclass operations of a plain-text API.
	 * **Design:** ISP — no schema for an answer the operation parses itself.
	 */
	protected text(operation: string, request: HttpClientRequest.HttpClientRequest): Effect.Effect<string, VendorCallError, HttpClient.HttpClient> {
		const context = this.contextOf(operation);
		return withVendorPolicy(sendText(request, context), context, this._policy);
	}

	/**
	 * Names one call.
	 *
	 * **Design:** SRP — one construction shared by both senders.
	 */
	private contextOf(operation: string): VendorCallContext {
		return { vendor: this._vendor, operation };
	}
}
