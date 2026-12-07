import { z } from "zod";

/** How long one vendor call may take by default: long enough for a slow payment API, short enough not to hold a request. */
export const DEFAULT_VENDOR_TIMEOUT_MS = 15_000;
/** Retries after the first attempt by default: two more tries ride out a blip without stacking load on an outage. */
export const DEFAULT_VENDOR_RETRY_ATTEMPTS = 2;
/** The first retry's delay by default; each later one doubles it, with jitter so callers do not retry in step. */
export const DEFAULT_VENDOR_RETRY_BASE_DELAY_MS = 200;

/** Retry settings: how many retries after the first attempt, and the first retry's delay. */
export const VendorRetryOptionsSchema = z.object({
	attempts: z.number().int().nonnegative().default(DEFAULT_VENDOR_RETRY_ATTEMPTS),
	baseDelayMs: z.number().int().positive().default(DEFAULT_VENDOR_RETRY_BASE_DELAY_MS),
});

/**
 * The options every vendor call takes: its time limit and its retries. Kits embed it in their own options schema,
 * so a product overrides the defaults per vendor (decision E1: defaults overridable).
 *
 * **How to use:** `VendorCallOptionsSchema.parse(input ?? {})` yields every field, defaults filled in.
 * **Where to use:** a kit's options schema (`retry` and `timeoutMs` keys) and {@link withVendorPolicy}.
 * **Design:** SRP — validation and defaults only; OCP — kits extend it with `.extend({…})`.
 */
export const VendorCallOptionsSchema = z.object({
	timeoutMs: z.number().int().positive().default(DEFAULT_VENDOR_TIMEOUT_MS),
	retry: VendorRetryOptionsSchema.default({ attempts: DEFAULT_VENDOR_RETRY_ATTEMPTS, baseDelayMs: DEFAULT_VENDOR_RETRY_BASE_DELAY_MS }),
});

/** The parsed options, every field present. */
export type VendorCallOptions = z.output<typeof VendorCallOptionsSchema>;
/** What a caller may pass: every field optional. */
export type VendorCallOptionsInput = z.input<typeof VendorCallOptionsSchema>;
