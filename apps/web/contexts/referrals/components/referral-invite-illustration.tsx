import { cn } from "@workspace/ui/lib/core/utils";
import * as React from "react";

export interface ReferralInviteIllustrationProps {
	readonly className?: string;
}

/**
 * The referrals empty state's picture: you in the middle, a gift on its way to two friends still to join. Drawn
 * only with theme tokens (`currentColor` is the brand, the rest are surface tokens), so it follows light, dark and
 * every app theme. Decorative — the empty state's title and text carry the message.
 */
export function ReferralInviteIllustration({ className }: ReferralInviteIllustrationProps): React.JSX.Element {
	return (
		<svg aria-hidden="true" viewBox="0 0 240 132" fill="none" className={cn("h-auto w-60 text-primary", className)}>
			{/* Dashed paths from you to each friend. */}
			<path d="M96 70 C 76 70, 64 56, 44 52" stroke="var(--border)" strokeWidth="2" strokeDasharray="4 5" strokeLinecap="round" />
			<path d="M144 70 C 164 70, 176 56, 196 52" stroke="var(--border)" strokeWidth="2" strokeDasharray="4 5" strokeLinecap="round" />

			{/* Friend, left: still to join (outlined). */}
			<circle cx="34" cy="50" r="22" fill="var(--card)" stroke="var(--border)" strokeWidth="2" />
			<circle cx="34" cy="44" r="7" fill="var(--muted)" />
			<path d="M21 63 a13 11 0 0 1 26 0" fill="var(--muted)" />

			{/* Friend, right: still to join (outlined). */}
			<circle cx="206" cy="50" r="22" fill="var(--card)" stroke="var(--border)" strokeWidth="2" />
			<circle cx="206" cy="44" r="7" fill="var(--muted)" />
			<path d="M193 63 a13 11 0 0 1 26 0" fill="var(--muted)" />

			{/* You: the brand-filled centre. */}
			<circle cx="120" cy="70" r="34" fill="currentColor" fillOpacity="0.12" />
			<circle cx="120" cy="70" r="26" fill="currentColor" />
			<circle cx="120" cy="62" r="8" fill="var(--primary-foreground)" />
			<path d="M105 84 a15 12 0 0 1 30 0" fill="var(--primary-foreground)" />

			{/* The gift travelling out, with a small sparkle. */}
			<rect x="150" y="18" width="24" height="20" rx="4" fill="var(--card)" stroke="currentColor" strokeWidth="2" />
			<path d="M150 25 H174 M162 18 V38" stroke="currentColor" strokeWidth="2" />
			<path d="M162 18 c-4 -7 -11 -4 -7 0 M162 18 c4 -7 11 -4 7 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
			<path d="M186 14 v8 M182 18 h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />

			{/* Ground line. */}
			<path d="M40 122 H200" stroke="var(--border)" strokeWidth="2" strokeLinecap="round" />
		</svg>
	);
}
