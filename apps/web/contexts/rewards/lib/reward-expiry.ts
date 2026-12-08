// How close an offer is to its end, as every consumer surface judges it (the landing hero and the detail page).
// One rule, so an offer reads "ending soon" everywhere or nowhere.

const DAY_MS = 86_400_000;

/** An offer ending within this many days (and not yet over) is "ending soon": the amber urgency cue. */
export const ENDING_SOON_DAYS = 3;

/** Whole days left until `expiryMs`, rounded up: 1 for anything ending within the next 24 hours, 0 or less once over. */
export function daysLeft(expiryMs: number, nowMs: number): number {
	return Math.ceil((expiryMs - nowMs) / DAY_MS);
}

/** True while the offer is still running and ends within {@link ENDING_SOON_DAYS} days. */
export function isEndingSoon(expiryMs: number, nowMs: number): boolean {
	const left = daysLeft(expiryMs, nowMs);
	return left > 0 && left <= ENDING_SOON_DAYS;
}
