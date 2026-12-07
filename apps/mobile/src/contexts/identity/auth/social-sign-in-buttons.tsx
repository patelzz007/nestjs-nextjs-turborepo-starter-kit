// ============================================
// social-sign-in-buttons.tsx - one "Continue with …" button per offered provider (@kit/social-sign-in)
// ============================================

import type { SocialProvider } from "@workspace/shared";
import { Button } from "@workspace/ui-native/components/button";
import * as React from "react";

import { SOCIAL_SIGN_IN_COPY } from "./use-social-sign-in";

export interface SocialSignInButtonsProps {
	/** The providers to offer, in order (nothing renders when empty). */
	readonly providers: readonly SocialProvider[];
	/** The provider being opened, whose button shows as loading; every button is disabled meanwhile. */
	readonly pendingProvider: SocialProvider | null;
	/** Disables every button (another sign-in step is running). */
	readonly disabled: boolean;
	readonly onSelect: (provider: SocialProvider) => void;
}

interface SocialProviderButtonProps {
	readonly provider: SocialProvider;
	readonly loading: boolean;
	readonly disabled: boolean;
	readonly onSelect: (provider: SocialProvider) => void;
}

/**
 * One provider's button.
 *
 * **Design:** SRP — binds its provider to the press (no inline closure per render of the list).
 */
function SocialProviderButton({ provider, loading, disabled, onSelect }: SocialProviderButtonProps): React.JSX.Element {
	const select = React.useCallback((): void => {
		onSelect(provider);
	}, [onSelect, provider]);
	return (
		<Button
			label={SOCIAL_SIGN_IN_COPY.continueWith(provider)}
			variant="outline"
			onPress={select}
			loading={loading}
			disabled={disabled}
			testID={`sign-in-social-${provider.toLowerCase()}`}
		/>
	);
}

/**
 * The sign-in screen's provider buttons.
 *
 * **How to use:** `<SocialSignInButtons providers={social.providers} pendingProvider={pending} disabled={busy} onSelect={start} />`.
 * **Where to use:** the sign-in screen, under the other ways to sign in.
 * **Design:** SRP — presentational and controlled: which providers, and what a press does, are the screen's.
 */
export function SocialSignInButtons({ providers, pendingProvider, disabled, onSelect }: SocialSignInButtonsProps): React.JSX.Element | null {
	if (providers.length === 0) {
		return null;
	}
	return (
		<>
			{providers.map((provider: SocialProvider): React.JSX.Element => (
				<SocialProviderButton
					key={provider}
					provider={provider}
					loading={pendingProvider === provider}
					disabled={disabled || (pendingProvider !== null && pendingProvider !== provider)}
					onSelect={onSelect}
				/>
			))}
		</>
	);
}
