"use client";

import { RewardInventoryBar } from "@/contexts/rewards/components/detail/inventory-bar";
import { RewardCategoryVisual } from "@/contexts/rewards/components/detail/category-visual";
import { RewardMerchantAvatar } from "@/components/dashboard/shared/merchant-avatar";
import { PLATFORM_DISPLAY_REGION, type CustomerTier, type RewardResponse } from "@workspace/shared";
import { TierBadge } from "@workspace/client/lib/contexts/tiers";
import { hasTierMark, isRewardLockedFor } from "@/contexts/tiers";
import { Badge } from "@workspace/ui/components/badge";
import { isRewardJustForViewer, JUST_FOR_YOU_LABEL } from "@/contexts/rewards/lib/reward-audience";
import { CoverImage } from "@workspace/ui/components/cover-image";
import { cn } from "@workspace/ui/lib/core/utils";
import { formatEpochMs } from "@workspace/ui/lib/format/date-time";
import { Clock, Lock } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { rewardTypeLabel } from "@workspace/client/lib/contexts/rewards/reward-offer";
import { REWARD_CARD_COVER_RATIO, REWARD_CARD_COVER_SIZES } from "@/contexts/rewards/lib/reward-cover";
import { childPath, ROUTE_PREFIXES } from "@/lib/routes";
import { isLowStock } from "@/contexts/rewards/lib/reward-stock";

export interface RewardCardProps {
	readonly reward: RewardResponse;
	readonly detailPathPrefix?: string;
	/** Loads the cover eagerly — only for the first card above the fold. */
	readonly priority?: boolean;
	/** The viewer's tier while tiers are on (ADR 085); `null` while they are off. */
	readonly viewerTier?: CustomerTier | null;
}

/**
 * Consumer reward tile — the offer's cover, then merchant context, copy and scarcity. The whole card opens the offer
 * (one stretched link on the title, no separate button); a sold-out card links nowhere. A locked reward is a teaser
 * (ADR 085) that says how it unlocks.
 */
export function RewardCard({ reward, detailPathPrefix = ROUTE_PREFIXES.dashboardRewards, priority = false, viewerTier = null }: RewardCardProps): React.JSX.Element {
	const expiryLabel = formatEpochMs(reward.expiryDate, "date", PLATFORM_DISPLAY_REGION);
	const isLow = isLowStock(reward.quantityRemaining, reward.quantityTotal);
	const isSoldOut = reward.quantityRemaining === 0;
	const isLocked = isRewardLockedFor(reward, viewerTier);
	const [cover] = reward.images;

	return (
		<article
			className={cn(
				"group relative flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-[border-color,box-shadow,transform] duration-200 motion-reduce:transition-none",
				isSoldOut ? "opacity-80" : "focus-within:border-primary/60 hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md motion-reduce:hover:translate-y-0",
			)}>
			{/* Edge to edge: the card's own radius and overflow round the cover's top corners. */}
			<div className="relative overflow-hidden border-b border-border/80">
				<CoverImage
					src={cover?.url}
					sources={cover?.sources}
					sizes={REWARD_CARD_COVER_SIZES}
					ratio={REWARD_CARD_COVER_RATIO}
					priority={priority}
					fallback={<RewardCategoryVisual category={reward.category} className="size-8" />}
					className={cn(
						"transition-transform duration-300 motion-reduce:transition-none",
						isSoldOut ? "grayscale" : "group-hover:scale-[1.03] motion-reduce:group-hover:scale-100",
					)}
				/>
				{isLow ? <Badge className="absolute top-3 left-3 border-transparent bg-tone-yellow-soft text-tone-yellow shadow-xs">Almost gone</Badge> : null}
				{isSoldOut ? <Badge className="absolute top-3 left-3 border-transparent bg-card text-foreground shadow-xs">Sold out</Badge> : null}
			</div>

			<div className="flex items-start gap-3 p-4 pb-0">
				<RewardMerchantAvatar reward={reward} size="lg" />
				<div className="min-w-0 flex-1 space-y-1.5">
					{reward.tenantName !== undefined ? <p className="truncate text-sm font-semibold text-foreground">{reward.tenantName}</p> : null}
					<div className="flex flex-wrap items-center gap-2">
						<Badge variant="secondary" className="capitalize">
							{reward.category}
						</Badge>
						<Badge variant="outline">{rewardTypeLabel(reward.rewardType)}</Badge>
						{isRewardJustForViewer(reward) ? <Badge variant="primary-light">{JUST_FOR_YOU_LABEL}</Badge> : null}
						{hasTierMark(reward, viewerTier) ? <TierBadge tier={reward.minimumTier} locked={isLocked} /> : null}
					</div>
				</div>
			</div>

			<div className="flex flex-1 flex-col gap-4 p-4 pt-3">
				<div className="space-y-2">
					<h2 className="text-lg leading-snug font-semibold tracking-tight text-foreground">
						{isSoldOut ? (
							reward.title
						) : (
							// The title is the card's one link; its `after:` box stretches over the whole card, so anywhere
							// on the card opens the offer while the accessible name stays the title.
							<Link
								href={childPath(detailPathPrefix, reward.id)}
								className="rounded-sm after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/50">
								{reward.title}
							</Link>
						)}
					</h2>
					<p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">{reward.description}</p>
				</div>

				<div className="mt-auto space-y-3">
					<RewardInventoryBar remaining={reward.quantityRemaining} total={reward.quantityTotal} />
					<div className="flex items-center gap-1.5 text-xs text-muted-foreground">
						<Clock className="size-3.5 shrink-0" aria-hidden="true" />
						<span>Valid until {expiryLabel}</span>
					</div>
					{isSoldOut || isLocked ? (
						<p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
							{isLocked && !isSoldOut ? <Lock className="size-3.5 shrink-0" aria-hidden="true" /> : null}
							{isSoldOut ? "Unavailable" : "See how to unlock"}
						</p>
					) : null}
				</div>
			</div>
		</article>
	);
}
