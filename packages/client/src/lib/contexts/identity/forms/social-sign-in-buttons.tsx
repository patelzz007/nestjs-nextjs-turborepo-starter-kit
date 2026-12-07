"use client";

// ============================================
// forms/social-sign-in-buttons.tsx - one "Continue with …" button per offered provider (@kit/social-sign-in)
// ============================================

import type { SocialProvider } from "@workspace/shared";
import { Button } from "@workspace/ui/components/button";
import { useCallback, type JSX } from "react";

import { SOCIAL_SIGN_IN_LABELS } from "./social-sign-in";

export interface SocialSignInButtonsProps {
	/** The providers to offer, in order (nothing renders when empty). */
	readonly providers: readonly SocialProvider[];
	/** The provider being opened, which reads as in progress; every button is disabled meanwhile. */
	readonly pendingProvider: SocialProvider | null;
	/** Disables every button (another sign-in step is running). */
	readonly disabled: boolean;
	readonly onSelect: (provider: SocialProvider) => void;
}

interface SocialProviderButtonProps {
	readonly provider: SocialProvider;
	readonly isPending: boolean;
	readonly disabled: boolean;
	readonly onSelect: (provider: SocialProvider) => void;
}

/**
 * One provider's button.
 *
 * **Design:** SRP — binds its provider to the click (no inline closure per render of the list).
 */
function SocialProviderButton({ provider, isPending, disabled, onSelect }: SocialProviderButtonProps): JSX.Element {
	const select = useCallback((): void => {
		onSelect(provider);
	}, [onSelect, provider]);
	return (
		<Button type="button" variant="outline" className="h-11 w-full" onClick={select} disabled={disabled}>
			{isPending ? SOCIAL_SIGN_IN_LABELS.redirecting(provider) : SOCIAL_SIGN_IN_LABELS.continueWith(provider)}
		</Button>
	);
}

/**
 * The sign-in page's provider buttons.
 *
 * **How to use:** `<SocialSignInButtons providers={social.providers} pendingProvider={pending} disabled={isLoading} onSelect={start} />`.
 * **Where to use:** the sign-in form's "or" section (and anywhere a provider is chosen, such as linking one).
 * **Design:** SRP — presentational and controlled: which providers, and what a click does, are the caller's.
 */
export function SocialSignInButtons({ providers, pendingProvider, disabled, onSelect }: SocialSignInButtonsProps): JSX.Element | null {
	if (providers.length === 0) {
		return null;
	}
	return (
		<div className="space-y-2">
			{providers.map((provider: SocialProvider): JSX.Element => (
				<SocialProviderButton
					key={provider}
					provider={provider}
					isPending={pendingProvider === provider}
					disabled={disabled || pendingProvider !== null}
					onSelect={onSelect}
				/>
			))}
		</div>
	);
}
