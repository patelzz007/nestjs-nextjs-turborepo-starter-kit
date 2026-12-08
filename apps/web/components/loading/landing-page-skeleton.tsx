"use client";

import { LANDING_LOADING_LABELS } from "@/components/loading/loading-labels";
import { cycledWidth, placeholderKeys } from "@workspace/ui/lib/skeleton/placeholders";
import { RewardBrowseBones } from "@/components/loading/reward-catalog-skeleton";
import { FEATURED_MERCHANT_LIMIT, FEATURED_OFFER_LIMIT } from "@/contexts/rewards/lib/featured-offers";
import { useRewardsViewMode } from "@workspace/client/lib/features/ui-preferences/facade";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { SkeletonRegion } from "@workspace/ui/components/skeleton-region";
import { cn } from "@workspace/ui/lib/core/utils";
import * as React from "react";

/** The hero's stats: live offers, pilot cities, redeem. */
const HERO_STAT_COUNT = 3;
const MERCHANT_CHIP_WIDTHS: readonly string[] = ["w-32", "w-24", "w-36", "w-28"];

/** `LandingHero` with a featured-offer preview: pill, display headline, intro, two actions and the stats beside the offer panel. */
function LandingHeroSkeleton(): React.JSX.Element {
	return (
		<section className="relative isolate -mt-16 overflow-hidden pt-16">
			<div className="pointer-events-none absolute inset-0 -z-10 bg-linear-to-b from-secondary via-background to-background" />
			<div className="mx-auto grid max-w-10xl grid-cols-1 items-center gap-10 px-4 pt-12 pb-14 sm:px-6 sm:pt-16 sm:pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14 lg:px-8 lg:pt-20 lg:pb-20">
				<div>
					<Skeleton variant="text" className="h-7 w-48" />
					<div className="mt-5 flex flex-col gap-3">
						<Skeleton className="h-11 w-full sm:h-14 lg:h-16" />
						<Skeleton className="h-11 w-3/4 sm:h-14 lg:h-16" />
					</div>
					<div className="mt-5 flex max-w-xl flex-col gap-3 py-1">
						<Skeleton variant="text" className="h-4 w-full" />
						<Skeleton variant="text" className="h-4 w-11/12" />
						<Skeleton variant="text" className="h-4 w-2/5" />
					</div>
					<div className="mt-8 flex flex-col gap-3 sm:flex-row">
						<Skeleton className="h-12 w-full sm:w-44" />
						<Skeleton className="h-12 w-full sm:w-52" />
					</div>
					<div className="mt-9 flex flex-wrap gap-x-8 gap-y-4">
						{placeholderKeys("hero-stat", HERO_STAT_COUNT).map((key) => (
							<div key={key} className="flex flex-col gap-1.5">
								<Skeleton variant="text" className="h-7 w-14" />
								<Skeleton variant="text" className="h-4 w-24" />
							</div>
						))}
					</div>
				</div>
				<OfferPanelSkeleton />
			</div>
		</section>
	);
}

/** The featured-offers panel: "Ending soon" heading, offer rows with their covers, the QR note. */
function OfferPanelSkeleton(): React.JSX.Element {
	return (
		<div className="w-full rounded-3xl border border-border bg-card p-3 sm:p-4">
			<div className="flex items-center justify-between gap-2 px-2 pt-1 pb-3">
				<Skeleton variant="text" className="h-5 w-28" />
				<Skeleton variant="text" className="h-4 w-16" />
			</div>
			<div className="space-y-2">
				{placeholderKeys("featured", FEATURED_OFFER_LIMIT).map((key) => (
					<div key={key} data-slot="featured-offer-skeleton" className="flex items-center gap-4 rounded-2xl bg-background p-3">
						<Skeleton className="aspect-[4/3] w-24 shrink-0 rounded-xl sm:w-28" />
						<div className="flex min-w-0 flex-1 flex-col gap-2">
							<Skeleton variant="text" className="h-4 w-4/5" />
							<Skeleton variant="text" className="h-3.5 w-3/5" />
							<Skeleton variant="text" className="mt-1.5 h-1 w-full max-w-60" />
						</div>
					</div>
				))}
			</div>
			<div className="mt-3 flex items-center gap-3 px-2 pb-1">
				<Skeleton className="size-8 rounded-lg" />
				<Skeleton variant="text" className="h-4 w-64" />
			</div>
		</div>
	);
}

/** `LandingMerchants`: the "Offers from local favourites" label beside a row of merchant chips. */
function LandingMerchantsSkeleton(): React.JSX.Element {
	return (
		<section className="border-b border-border/80 py-10">
			<div className="mx-auto flex max-w-10xl flex-col items-center gap-5 px-4 sm:px-6 lg:flex-row lg:gap-8 lg:px-8">
				<Skeleton variant="text" className="h-4 w-48" />
				<div className="flex flex-wrap justify-center gap-2.5 lg:justify-start">
					{placeholderKeys("merchant", FEATURED_MERCHANT_LIMIT).map((key, index) => (
						<Skeleton key={key} variant="text" className={cn("h-9", cycledWidth(MERCHANT_CHIP_WIDTHS, index, "w-28"))} />
					))}
				</div>
			</div>
		</section>
	);
}

/**
 * The landing page (`/`) while the server reads the session and the catalog:
 * hero with the offer panel, the merchant strip, and the "Live offers"
 * catalog section in the visitor's saved grid/list layout. Sits inside
 * `LandingShell`, which stays real.
 */
export function LandingPageSkeleton(): React.JSX.Element {
	const viewMode = useRewardsViewMode();
	return (
		<SkeletonRegion labels={LANDING_LOADING_LABELS}>
			<LandingHeroSkeleton />
			<LandingMerchantsSkeleton />
			<section className="mx-auto max-w-10xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
				<RewardBrowseBones variant="landing" viewMode={viewMode} />
			</section>
		</SkeletonRegion>
	);
}
