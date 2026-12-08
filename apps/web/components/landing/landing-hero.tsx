import { RewardCategoryVisual } from "@/contexts/rewards/components/detail/category-visual";
import { RewardInventoryBar } from "@/contexts/rewards/components/detail/inventory-bar";
import type { FeaturedOffer } from "@/contexts/rewards/lib/featured-offers";
import { Badge } from "@workspace/ui/components/badge";
import { buttonVariants } from "@workspace/ui/components/button";
import { CoverImage } from "@workspace/ui/components/cover-image";
import { PLATFORM_DISPLAY_REGION } from "@workspace/shared";
import { cn } from "@workspace/ui/lib/core/utils";
import { formatEpochMs } from "@workspace/ui/lib/format/date-time";
import { ChevronRight, MapPin, QrCode, Ticket } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { REWARD_LIST_ROW_COVER_RATIO, REWARD_THUMBNAIL_SIZES } from "@/contexts/rewards/lib/reward-cover";
import { landingSectionPath, LANDING_SECTION_IDS, publicRewardDetailPath } from "@/lib/routes";
import { appRoute } from "@workspace/client/lib/navigation/app-route";

/** Cities in the pilot — the only places offers are redeemable today. */
const PILOT_CITIES: readonly string[] = ["Kuala Lumpur", "Melaka"];

export interface LandingHeroProps {
	/** Claimable offers to preview, soonest-ending first (empty hides the preview). */
	readonly featuredOffers: readonly FeaturedOffer[];
	/** Live offers in the catalogue; `undefined` when the count could not be loaded. */
	readonly liveOfferCount: number | undefined;
	/** Where the secondary call to action leads: sign-in for guests, the dashboard once signed in. */
	readonly secondaryAction: { readonly label: string; readonly href: string };
}

/**
 * Landing hero: the pitch and two calls to action beside a panel of REAL,
 * current offers — no device mock-up, no decorative underline. It extends up
 * beneath the transparent landing header (`-mt-16 pt-16`), so header and hero
 * read as one surface until the page scrolls. Presentational — the page
 * selects the offers and the action.
 */
export function LandingHero({ featuredOffers, liveOfferCount, secondaryAction }: LandingHeroProps): React.JSX.Element {
	const hasPreview = featuredOffers.length > 0;

	return (
		<section aria-labelledby="landing-hero-heading" className="relative isolate -mt-16 overflow-hidden pt-16">
			<HeroBackdrop />

			<div
				className={cn(
					"mx-auto grid grid-cols-1 items-center gap-10 px-4 pt-12 pb-14 sm:px-6 sm:pt-16 sm:pb-16 lg:gap-14 lg:px-8 lg:pt-20 lg:pb-20",
					hasPreview ? "max-w-10xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : "max-w-3xl text-center",
				)}>
				<div>
					<p className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-background/70 px-3 py-1 text-xs font-semibold tracking-wide text-primary uppercase">
						<MapPin className="size-3.5" aria-hidden="true" />
						{PILOT_CITIES.join(" & ")} pilot
					</p>
					<h1
						id="landing-hero-heading"
						className="mt-5 font-[family-name:var(--font-heading)] text-5xl leading-[1.02] font-bold tracking-tight text-balance text-foreground sm:text-6xl lg:text-7xl">
						Rewards from the places you <span className="text-primary">already love</span>
					</h1>
					<p className={cn("mt-5 max-w-xl text-base leading-relaxed text-pretty text-muted-foreground", !hasPreview && "mx-auto")}>
						Free items and discounts from local cafés, restaurants and shops. Look around without an account — sign in when you&apos;re ready to claim, then redeem in store
						with a QR code.
					</p>

					<div className={cn("mt-8 flex flex-col gap-3 sm:flex-row", !hasPreview && "justify-center")}>
						<Link href={landingSectionPath(LANDING_SECTION_IDS.rewards)} className={cn(buttonVariants({ size: "lg" }), "h-12 min-w-44 px-5")}>
							Browse offers
						</Link>
						<Link href={appRoute(secondaryAction.href)} className={cn(buttonVariants({ size: "lg", variant: "outline" }), "h-12 min-w-44 bg-background/70 px-5")}>
							{secondaryAction.label}
						</Link>
					</div>

					<dl className={cn("mt-9 flex flex-wrap gap-x-8 gap-y-4", !hasPreview && "justify-center")}>
						<HeroStat icon={<Ticket className="size-4" aria-hidden="true" />} label="Live offers" value={liveOfferCount === undefined ? "—" : String(liveOfferCount)} />
						<HeroStat icon={<MapPin className="size-4" aria-hidden="true" />} label="Pilot cities" value={String(PILOT_CITIES.length)} />
						<HeroStat icon={<QrCode className="size-4" aria-hidden="true" />} label="Redeem" value="In store" />
					</dl>
				</div>

				{hasPreview ? <OfferPanel offers={featuredOffers} /> : null}
			</div>
		</section>
	);
}

/** Decorative backdrop — one soft brand field over a faint dot grid, all from theme tokens. */
function HeroBackdrop(): React.JSX.Element {
	return (
		<div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
			<div className="absolute inset-0 bg-linear-to-b from-secondary via-background to-background" />
			<div className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,var(--border)_1px,transparent_0)] mask-[linear-gradient(to_bottom,black,transparent_85%)] bg-size-[22px_22px]" />
			<div className="absolute top-0 -right-40 size-[40rem] rounded-full bg-[radial-gradient(closest-side,oklch(from_var(--primary)_l_c_h_/_0.14),transparent)]" />
			<div className="absolute inset-x-0 bottom-0 h-px bg-linear-to-r from-transparent via-border to-transparent" />
		</div>
	);
}

interface HeroStatProps {
	readonly icon: React.ReactNode;
	readonly label: string;
	readonly value: string;
}

/**
 * One stat: a `<dt>`/`<dd>` pair in the single `<div>` a description list allows around it (anything else
 * between the `<dl>` and its terms breaks the list for screen readers). The value leads, large; the label and its
 * decorative icon sit under it. No box around it — whitespace separates the stats.
 */
function HeroStat({ icon, label, value }: HeroStatProps): React.JSX.Element {
	return (
		<div className="flex flex-col-reverse gap-1 text-left">
			<dt className="flex items-center gap-1.5 text-sm text-muted-foreground">
				<span aria-hidden="true" className="text-primary">
					{icon}
				</span>
				{label}
			</dt>
			<dd className="text-2xl font-bold tracking-tight text-foreground tabular-nums">{value}</dd>
		</div>
	);
}

interface OfferPanelProps {
	readonly offers: readonly FeaturedOffer[];
}

/**
 * The real offers ending soonest, each a link to its detail page — the product itself, not a picture of a phone.
 * An offer inside the ending-soon window carries the amber urgency badge.
 */
function OfferPanel({ offers }: OfferPanelProps): React.JSX.Element {
	return (
		<section aria-labelledby="landing-featured-heading" className="w-full rounded-3xl border border-border bg-card p-3 shadow-lg shadow-primary/5 sm:p-4">
			<div className="flex items-center justify-between gap-2 px-2 pt-1 pb-3">
				<h2 id="landing-featured-heading" className="text-base font-semibold tracking-tight text-foreground">
					Ending soon
				</h2>
				<span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
					<span aria-hidden="true" className="size-1.5 rounded-full bg-success motion-safe:animate-pulse" />
					Live now
				</span>
			</div>

			<ul className="space-y-2">
				{offers.map((offer: FeaturedOffer, index: number): React.JSX.Element => (
					<li key={offer.id}>
						<Link
							href={publicRewardDetailPath(offer.id)}
							className="group flex items-center gap-4 rounded-2xl border border-transparent bg-background p-3 transition-colors hover:border-primary/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
							{/* The hero sits above the fold, so its first cover loads eagerly. */}
							<CoverImage
								src={offer.coverImageUrl}
								sources={offer.coverSources}
								sizes={REWARD_THUMBNAIL_SIZES}
								ratio={REWARD_LIST_ROW_COVER_RATIO}
								priority={index === 0}
								fallback={<RewardCategoryVisual category={offer.category} className="size-6 text-primary" />}
								className="w-24 shrink-0 rounded-xl sm:w-28"
							/>
							<span className="min-w-0 flex-1">
								{offer.endingSoon ? <Badge className="mb-1.5 border-transparent bg-tone-yellow-soft text-tone-yellow">Ending soon</Badge> : null}
								<span className="line-clamp-2 block text-base leading-snug font-semibold text-foreground">{offer.title}</span>
								<span className="mt-1 flex min-w-0 gap-2 text-sm text-muted-foreground">
									{offer.merchantName === undefined ? null : <span className="truncate font-medium">{offer.merchantName}</span>}
									<span className="shrink-0">Until {formatEpochMs(offer.expiryDate, "dayMonth", PLATFORM_DISPLAY_REGION)}</span>
								</span>
								<RewardInventoryBar compact remaining={offer.remaining} total={offer.total} className="mt-2.5 max-w-60" />
							</span>
							<ChevronRight
								className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transition-none"
								aria-hidden="true"
							/>
						</Link>
					</li>
				))}
			</ul>

			<p className="mt-3 flex items-center gap-3 px-2 pb-1 text-sm text-muted-foreground">
				<span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
					<QrCode className="size-4" />
				</span>
				Claim online, then show the QR code at the counter.
			</p>
		</section>
	);
}
