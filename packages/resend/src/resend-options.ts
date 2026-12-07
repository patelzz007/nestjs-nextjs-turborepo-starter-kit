import { VendorCallOptionsSchema, type VendorEndpoint } from "@kit/effect";
import { z } from "zod";

// Resend (https://resend.com/docs/api-reference). Every call carries the API key as a Bearer token; bodies are JSON.

/** Resend's API host. */
export const RESEND_BASE_URL = "https://api.resend.com";

/** What the kit needs: the API key and the call policy (time limit, retries; defaults from `@kit/effect`). */
export const ResendOptionsSchema = VendorCallOptionsSchema.extend({ apiKey: z.string().min(1) });
export type ResendOptions = z.output<typeof ResendOptionsSchema>;
export type ResendOptionsInput = z.input<typeof ResendOptionsSchema>;

/**
 * The base URL and fixed headers every Resend call is sent with.
 *
 * **How to use:** `forVendor(transport, resendEndpoint(options))`.
 * **Where to use:** building the kit's HTTP layer ({@link ResendClient} does it).
 * **Design:** SRP — authentication in one place; the API class never sees the key.
 */
export function resendEndpoint(options: ResendOptions): VendorEndpoint {
	return { baseUrl: RESEND_BASE_URL, headers: { authorization: `Bearer ${options.apiKey}`, accept: "application/json" } };
}
