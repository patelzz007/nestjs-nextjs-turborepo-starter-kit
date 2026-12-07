// ============================================
// contracts/iana-time-zone.ts - an IANA time zone name the runtime understands
// ============================================
// Design: Value Object (a refined zod schema); the rule is the runtime's own `Intl` database, so the schema never
// drifts from what `Intl.DateTimeFormat` (and Postgres, which ships the same tz database) accepts.

import { z } from "zod";

/** Longest IANA time zone name accepted (the longest real one is 32 characters). */
const IANA_TIME_ZONE_MAX_LENGTH = 64;

/**
 * Whether `value` names a time zone `Intl.DateTimeFormat` accepts (`Asia/Kuala_Lumpur`, `UTC`).
 *
 * **How to use:** `isIanaTimeZone(header)`; prefer {@link IanaTimeZoneSchema} at a boundary.
 * **Where to use:** anywhere a time zone arrives as text (config, a request, a CDN header).
 * **Design:** Pure predicate — delegates to the runtime's tz database instead of a copied list.
 */
export function isIanaTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

/** An IANA time zone name the runtime (and Postgres) understands, e.g. `Asia/Kuala_Lumpur`. */
export const IanaTimeZoneSchema = z.string().min(1).max(IANA_TIME_ZONE_MAX_LENGTH).refine(isIanaTimeZone, { error: "Must be an IANA time zone such as Asia/Kuala_Lumpur" });
