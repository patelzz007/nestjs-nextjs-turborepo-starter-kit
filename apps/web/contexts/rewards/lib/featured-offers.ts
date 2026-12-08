import type { RewardImageSource, RewardResponse } from "@workspace/shared";

import { isEndingSoon } from "@/contexts/rewards/lib/reward-expiry";

/** How many offers the landing hero previews. */
export const FEATURED_OFFER_LIMIT = 3;

/** One offer as the landing hero shows it — display data only. */
export interface FeaturedOffer {
	readonly id: string;
	readonly title: string;
	readonly merchantName: string | undefined;
	readonly category: string;
	/** The offer's cover (its first image) — the preview's thumbnail; `null` if it has none to show. */
	readonly coverImageUrl: string | null;
	/** The cover's renditions, for `srcset`. */
	readonly coverSources: readonly RewardImageSource[];
	readonly remaining: number;
	readonly total: number;
	readonly expiryDate: number;
	/** Ends soon (`isEndingSoon`, `reward-expiry.ts`) as of the page's `now` — the hero marks it with the amber urgency cue. */
	readonly endingSoon: boolean;
}

/**
 * The offers the landing hero features: still claimable (stock left, not yet
 * expired), soonest-ending first, at most {@link FEATURED_OFFER_LIMIT}. Pure —
 * the page passes `now` so the selection is deterministic in tests.
 */
export function selectFeaturedOffers(rewards: readonly RewardResponse[], now: number, limit: number = FEATURED_OFFER_LIMIT): readonly FeaturedOffer[] {
	// `filter` returns a new array, so sorting it never mutates the caller's list.
	return rewards
		.filter((reward: RewardResponse): boolean => reward.quantityRemaining > 0 && reward.expiryDate > now)
		.sort((left: RewardResponse, right: RewardResponse): number => left.expiryDate - right.expiryDate)
		.slice(0, limit)
		.map((reward: RewardResponse): FeaturedOffer => {
			const [cover] = reward.images;
			return {
				id: reward.id,
				title: reward.title,
				merchantName: reward.tenantName,
				category: reward.category,
				coverImageUrl: cover?.url ?? null,
				coverSources: cover?.sources ?? [],
				remaining: reward.quantityRemaining,
				total: reward.quantityTotal,
				expiryDate: reward.expiryDate,
				endingSoon: isEndingSoon(reward.expiryDate, now),
			};
		});
}

/** How many merchants the landing strip names. */
export const FEATURED_MERCHANT_LIMIT = 8;

/**
 * Distinct merchant names behind the given offers, in first-seen order, at
 * most `limit` — the landing names only merchants with a live offer.
 */
export function selectMerchantNames(rewards: readonly RewardResponse[], limit: number = FEATURED_MERCHANT_LIMIT): readonly string[] {
	const names = new Set<string>();
	for (const reward of rewards) {
		const name: string | undefined = reward.tenantName?.trim();
		if (name !== undefined && name.length > 0) names.add(name);
		if (names.size === limit) break;
	}
	return [...names];
}
