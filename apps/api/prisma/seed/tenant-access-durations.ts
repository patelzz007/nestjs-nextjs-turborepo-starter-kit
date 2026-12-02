// How long the seed's demo access lasts (ADR 067), measured from the moment the seed runs. Shared with the e2e
// fixture that renews that access in its own database copy (e2e/support/seeded-temporary-access.ts).

export const SEED_HOUR_MS = 60 * 60 * 1000;
/** The temporary grant runs out 48 hours after the seed (the "48 h for a cashier" case). */
export const TEMPORARY_GRANT_HOURS = 48;
/** The temporary share runs out a week after the seed. */
export const TEMPORARY_SHARE_HOURS = 7 * 24;
/** The lapsed grant ended this long before the seed: shown, but no longer in force. */
export const LAPSED_GRANT_HOURS_AGO = 6;
