import { createHmac } from "node:crypto";

import { VendorCallOptionsSchema, type VendorEndpoint } from "@kit/effect";
import { z } from "zod";

// CHIP (https://docs.chip-in.asia). Two APIs with their own hosts and credentials:
// - Collect (`https://gate.chip-in.asia/api/v1`): payments in. A Bearer secret key; the brand id names the shop.
//   Success callbacks are signed with the company public key, webhooks with each webhook's own key (RSA-SHA256).
// - Send (`https://api.chip-in.asia/api`, staging `https://staging-api.chip-in.asia/api`): payouts. A Bearer API key and,
//   on every request, `epoch` (Unix seconds, within 30 s of CHIP's clock) and `checksum` (hex HMAC-SHA512 of
//   `epoch + apiKey` under the API secret). Webhooks are signed RSA-SHA512 with each webhook's own key.

/** CHIP Collect's host (one for live and test: a test key makes test purchases). */
export const CHIP_COLLECT_BASE_URL = "https://gate.chip-in.asia/api/v1";
/** CHIP Send's two environments. */
export const CHIP_SEND_BASE_URLS = { production: "https://api.chip-in.asia/api", sandbox: "https://staging-api.chip-in.asia/api" } satisfies Readonly<Record<string, string>>;

/** What CHIP Collect needs: the secret key, the brand, the company public key (PEM) and the call policy. */
export const ChipOptionsSchema = VendorCallOptionsSchema.extend({
	secretKey: z.string().min(1),
	brandId: z.string().min(1),
	/** The company public key (PEM) that signs success callbacks (`GET /public_key/` answers it). */
	publicKeyPem: z.string().min(1),
});
export type ChipOptions = z.output<typeof ChipOptionsSchema>;
export type ChipOptionsInput = z.input<typeof ChipOptionsSchema>;

/** What CHIP Send needs: the API key and secret (CHIP Control → Settings → Applications), the environment, the policy. */
export const ChipSendOptionsSchema = VendorCallOptionsSchema.extend({
	apiKey: z.string().min(1),
	apiSecret: z.string().min(1),
	sandbox: z.boolean(),
});
export type ChipSendOptions = z.output<typeof ChipSendOptionsSchema>;
export type ChipSendOptionsInput = z.input<typeof ChipSendOptionsSchema>;

/** A clock in epoch milliseconds, injectable so the Send checksum is testable. */
export type EpochMsClock = () => number;

const MS_PER_SECOND = 1000;

/**
 * The base URL and fixed headers of every CHIP Collect call.
 *
 * **How to use:** `forVendor(transport, chipCollectEndpoint(options))`.
 * **Where to use:** building the Collect layer ({@link ChipClient} does it).
 * **Design:** SRP — authentication in one place; the API class never sees the key.
 */
export function chipCollectEndpoint(options: ChipOptions): VendorEndpoint {
	return { baseUrl: CHIP_COLLECT_BASE_URL, headers: { authorization: `Bearer ${options.secretKey}`, accept: "application/json" } };
}

/**
 * The base URL and fixed headers of every CHIP Send call (the per-request `epoch` and `checksum` are added by
 * {@link chipSendSignatureHeaders} when each request is sent).
 *
 * **How to use:** `forVendor(transport, chipSendEndpoint(options))`.
 * **Where to use:** building the Send layer ({@link ChipSendClient} does it).
 * **Design:** SRP — environment and Bearer key in one place.
 */
export function chipSendEndpoint(options: ChipSendOptions): VendorEndpoint {
	return {
		baseUrl: options.sandbox ? CHIP_SEND_BASE_URLS.sandbox : CHIP_SEND_BASE_URLS.production,
		headers: { authorization: `Bearer ${options.apiKey}`, accept: "application/json" },
	};
}

/**
 * The `epoch` and `checksum` headers of one CHIP Send request: `checksum = hex(HMAC-SHA512(apiSecret, epoch + apiKey))`,
 * with `epoch` the current Unix time in seconds. Computed for every request (a reused checksum expires in 30 s).
 *
 * **How to use:** `chipSendSignatureHeaders(apiKey, apiSecret, Date.now())`.
 * **Where to use:** the Send layer, per request; tests check it against CHIP's documented example.
 * **Design:** SRP — pure (the time is a parameter), so it is tested without a clock.
 */
export function chipSendSignatureHeaders(apiKey: string, apiSecret: string, nowMs: number): Readonly<Record<string, string>> {
	const epoch = String(Math.floor(nowMs / MS_PER_SECOND));
	return { epoch, checksum: createHmac("sha512", apiSecret).update(`${epoch}${apiKey}`).digest("hex") };
}
