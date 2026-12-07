import { VendorCallOptionsSchema, type VendorEndpoint } from "@kit/effect";
import { z } from "zod";

// Billplz (https://billplz.github.io/api_slate), API v3 and v4. Authentication is HTTP Basic with the API secret key
// as the user name and no password; bodies are JSON (Billplz takes form or JSON). Sandbox and production are separate
// accounts with separate keys.

/** Billplz's two environments (the version, `/v3` or `/v4`, is part of each operation's path). */
export const BILLPLZ_BASE_URLS = { production: "https://www.billplz.com/api", sandbox: "https://www.billplz-sandbox.com/api" } satisfies Readonly<Record<string, string>>;

/**
 * What the kit needs: the API secret key, the collection checkouts are opened in, the X Signature key, the environment,
 * and the call policy (time limit, retries; defaults from `@kit/effect`).
 */
export const BillplzOptionsSchema = VendorCallOptionsSchema.extend({
	apiKey: z.string().min(1),
	collectionId: z.string().min(1),
	xSignatureKey: z.string().min(1),
	sandbox: z.boolean(),
});
/** The parsed options, every field present. */
export type BillplzOptions = z.output<typeof BillplzOptionsSchema>;
/** What a caller passes: the call policy may be left out. */
export type BillplzOptionsInput = z.input<typeof BillplzOptionsSchema>;

/**
 * The base URL and fixed headers every Billplz call is sent with.
 *
 * **How to use:** `forVendor(transport, billplzEndpoint(options))`.
 * **Where to use:** building the kit's HTTP layer ({@link BillplzClient} does it).
 * **Design:** SRP — the environment and authentication in one place; the API class never sees the key.
 */
export function billplzEndpoint(options: BillplzOptions): VendorEndpoint {
	return {
		baseUrl: options.sandbox ? BILLPLZ_BASE_URLS.sandbox : BILLPLZ_BASE_URLS.production,
		headers: { authorization: `Basic ${Buffer.from(`${options.apiKey}:`).toString("base64")}`, accept: "application/json" },
	};
}
