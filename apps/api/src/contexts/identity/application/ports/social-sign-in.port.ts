import type { SocialProfile, SocialProvider } from "@kit/social-sign-in";

/** What a started sign-in puts in the provider's URL (the redirect URI is the adapter's: one per deployment). */
export interface SocialAuthorizationParams {
	readonly state: string;
	readonly codeChallenge: string;
	readonly nonce: string;
}

/** What completing a sign-in hands the provider back. */
export interface SocialCodeParams {
	readonly code: string;
	readonly codeVerifier: string;
	readonly nonce: string;
}

/**
 * The sign-in providers this deployment is configured with. A provider that is not configured throws
 * `SocialProviderUnavailableError`; a provider that cannot be reached throws `SocialProviderUnreachableError`.
 */
export interface SocialSignInPort {
	/** The configured providers, in button order. */
	configuredProviders(): readonly SocialProvider[];
	/** The provider's sign-in page for a started attempt. */
	authorizationUrl(provider: SocialProvider, params: SocialAuthorizationParams): string;
	/** The verified person behind a code, or `null` when the provider refused the code or its token does not verify. */
	profile(provider: SocialProvider, params: SocialCodeParams): Promise<SocialProfile | null>;
}
