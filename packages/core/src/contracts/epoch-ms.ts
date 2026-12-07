import { z } from "zod";

/**
 * Epoch milliseconds (UTC): the single time representation across the database, the API and the UI. Branded (via
 * zod's `$brand`) so an ISO string or any other plain number can never silently flow where a timestamp is expected.
 */
export type EpochMs = z.output<typeof EpochMsSchema>;

/**
 * Zod schema for epoch-ms timestamps. Runtime validation accepts any non-negative integer (milliseconds); the output
 * type is branded `EpochMs`, so consumers get strict typing and ISO-string regressions fail to compile.
 */
export const EpochMsSchema = z.number().int().nonnegative().brand("EpochMs");

/**
 * The one sanctioned way to stamp "now" as an epoch-ms value.
 *
 * **How to use:** `createdAt: nowEpochMs()`.
 * **Where to use:** code without an injected `Clock` (prefer the clock where tests need to move time).
 * **Design:** branded factory (every timestamp passes the schema).
 */
export function nowEpochMs(): EpochMs {
	return EpochMsSchema.parse(Date.now());
}

/**
 * A plain number as an `EpochMs`. Normalises non-integer inputs (bucket-boundary math like
 * `fromMs + i * (span / 24)`) by rounding to the nearest millisecond before validating.
 *
 * **How to use:** `const dueAt = epochMs(now + delayMs)`.
 * **Where to use:** turning computed numbers back into timestamps.
 * **Design:** branded factory (rounds, then validates; throws on a negative time).
 */
export function epochMs(value: number): EpochMs {
	return EpochMsSchema.parse(Math.round(value));
}
