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

const EXPIRY_PATTERN = /^(?<value>\d+)(?<unit>[smhd])?$/;
/** The groups of a matched expiry; a number without a unit is minutes. */
const ExpiryGroupsSchema = z.object({ value: z.string(), unit: z.enum(["s", "m", "h", "d"]).default("m") });

/**
 * Parse an expiry duration string (e.g. "15m", "7d", "1h") into milliseconds.
 *
 * Supported suffixes:
 *  - `s` → seconds
 *  - `m` → minutes (default if no suffix)
 *  - `h` → hours
 *  - `d` → days
 *
 * @example parseExpiryToMilliseconds("15m") // 900000
 * @example parseExpiryToMilliseconds("7d")  // 604800000
 */
export const parseExpiryToMilliseconds = (expiry: string): number => {
	const parsed = ExpiryGroupsSchema.safeParse(EXPIRY_PATTERN.exec(expiry)?.groups);
	if (!parsed.success) {
		throw new Error(`Invalid expiry format: "${expiry}". Expected format: <number><s|m|h|d> (e.g. "15m", "7d")`);
	}
	return Number.parseInt(parsed.data.value, DECIMAL_RADIX) * MS_PER_EXPIRY_UNIT[parsed.data.unit];
};

/**
 * Parse an expiry duration string into seconds (for JWT `expiresIn`).
 * Delegates to parseExpiryToMilliseconds and divides by 1000.
 *
 * @example parseExpiryToSeconds("15m") // 900
 * @example parseExpiryToSeconds("7d")  // 604800
 */
export const parseExpiryToSeconds = (expiry: string): number => {
	return Math.round(parseExpiryToMilliseconds(expiry) / MS_PER_SECOND);
};
