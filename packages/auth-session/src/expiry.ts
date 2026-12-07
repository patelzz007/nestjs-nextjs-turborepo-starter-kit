import { z } from "zod";

const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const DECIMAL_RADIX = 10;

/** Milliseconds in one of each expiry unit. */
const MS_PER_EXPIRY_UNIT: Readonly<Record<"s" | "m" | "h" | "d", number>> = {
	s: MS_PER_SECOND,
	m: MS_PER_SECOND * SECONDS_PER_MINUTE,
	h: MS_PER_SECOND * SECONDS_PER_MINUTE * MINUTES_PER_HOUR,
	d: MS_PER_SECOND * SECONDS_PER_MINUTE * MINUTES_PER_HOUR * HOURS_PER_DAY,
};

/** `<number><unit>`; a number without a unit is minutes. */
const EXPIRY_PATTERN = /^(?<value>\d+)(?<unit>[smhd])?$/u;
const ExpiryGroupsSchema = z.object({ value: z.string(), unit: z.enum(["s", "m", "h", "d"]).default("m") });

/**
 * An expiry such as `"15m"`, `"7d"`, `"1h"` or `"30s"` in milliseconds (a bare number is minutes); throws for any other
 * text, so a malformed setting fails at start-up.
 *
 * **How to use:** `expiryToMilliseconds(config.accessTokenExpiry)`.
 * **Where to use:** reading token lifetimes from configuration.
 * **Design:** SRP — one format; validated by a schema over named groups.
 */
export function expiryToMilliseconds(expiry: string): number {
	const parsed = ExpiryGroupsSchema.safeParse(EXPIRY_PATTERN.exec(expiry)?.groups);
	if (!parsed.success) {
		throw new Error(`Invalid expiry format: "${expiry}". Expected format: <number><s|m|h|d> (e.g. "15m", "7d")`);
	}
	return Number.parseInt(parsed.data.value, DECIMAL_RADIX) * MS_PER_EXPIRY_UNIT[parsed.data.unit];
}

/**
 * An expiry in whole seconds (a JWT's `expiresIn`).
 *
 * **How to use:** `expiryToSeconds("15m")` → 900.
 * **Where to use:** signing tokens.
 * **Design:** SRP — delegates to {@link expiryToMilliseconds} (DRY).
 */
export function expiryToSeconds(expiry: string): number {
	return Math.round(expiryToMilliseconds(expiry) / MS_PER_SECOND);
}
