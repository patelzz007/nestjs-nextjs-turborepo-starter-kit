import { VendorCallOptionsSchema, type VendorEndpoint } from "@kit/effect";
import { z } from "zod";

// HitPay (https://docs.hitpayapp.com/apis/overview), API v1. Every call carries the business API key in
// `X-BUSINESS-API-KEY`, with `X-Requested-With: XMLHttpRequest`; bodies are JSON. Sandbox and production are separate
// accounts with separate keys.

/** HitPay's two environments. */
export const HITPAY_BASE_URLS = { production: "https://api.hit-pay.com/v1", sandbox: "https://api.sandbox.hit-pay.com/v1" } satisfies Readonly<Record<string, string>>;

/**
 * What the kit needs: the API key, the salt of the webhook endpoint registered in HitPay's dashboard (it signs
 * `Hitpay-Signature`), the environment, and the call policy (time limit, retries; defaults from `@kit/effect`).
 */
export const HitpayOptionsSchema = VendorCallOptionsSchema.extend({
	apiKey: z.string().min(1),
	salt: z.string().min(1),
	sandbox: z.boolean(),
});
/** The parsed options, every field present. */
export type HitpayOptions = z.output<typeof HitpayOptionsSchema>;
/** What a caller passes: the call policy may be left out. */
export type HitpayOptionsInput = z.input<typeof HitpayOptionsSchema>;

/**
 * The base URL and fixed headers every HitPay call is sent with.
 *
 * **How to use:** `forVendor(transport, hitpayEndpoint(options))`.
 * **Where to use:** building the kit's HTTP layer ({@link HitpayClient} does it).
 * **Design:** SRP — the environment and authentication in one place; the API class never sees the key.
 */
export function hitpayEndpoint(options: HitpayOptions): VendorEndpoint {
	return {
		baseUrl: options.sandbox ? HITPAY_BASE_URLS.sandbox : HITPAY_BASE_URLS.production,
		headers: { "x-business-api-key": options.apiKey, "x-requested-with": "XMLHttpRequest", accept: "application/json" },
	};
}
