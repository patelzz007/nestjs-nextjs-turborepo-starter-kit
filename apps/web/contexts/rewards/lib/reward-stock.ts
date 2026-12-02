// How much of an offer is left, as every consumer surface shows it (the card, the list row, the detail page and
// its stock bar). One rule, so an offer reads "almost gone" everywhere or nowhere.

/** Stock at or below this share of the total is low ("Almost gone", "Low", the amber bar). */
export const LOW_STOCK_SHARE = 0.2;

const FULL_PERCENT = 100;

/** The share of the stock left, 0–1; `0` for an offer without a stock total. */
function shareLeft(remaining: number, total: number): number {
	return total > 0 ? remaining / total : 0;
}

/**
 * True while some stock is left but no more than {@link LOW_STOCK_SHARE} of it. Judged on the exact share, never the
 * rounded percentage: 1 left of 1,000 is 0.1%, which rounds to 0% but is the scarcest an offer gets.
 */
export function isLowStock(remaining: number, total: number): boolean {
	return remaining > 0 && total > 0 && shareLeft(remaining, total) <= LOW_STOCK_SHARE;
}

/** The share left as a whole percentage, for a bar's width. */
export function percentLeft(remaining: number, total: number): number {
	return Math.round(shareLeft(remaining, total) * FULL_PERCENT);
}
