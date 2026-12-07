import { z } from "zod";

// The browser-safe part of @kit/social-sign-in (Zod only): the provider and purpose vocabularies and the shapes of
// the secrets that cross the wire. Web, admin, merchant and mobile import only this entry.

/** The providers the kit signs in with (decision A1); the engine is generic, so another is one more class. */
export const SocialProviderSchema = z.enum(["GOOGLE", "APPLE", "MICROSOFT", "GITHUB", "FACEBOOK"]);
export type SocialProvider = z.infer<typeof SocialProviderSchema>;

/** Every provider, in the order sign-in pages show their buttons. */
export const SOCIAL_PROVIDERS: readonly SocialProvider[] = SocialProviderSchema.options;

/** Why a sign-in attempt was started: to sign in, or to link a provider to the signed-in account. */
export const SocialSignInPurposeSchema = z.enum(["SIGN_IN", "LINK"]);
export type SocialSignInPurpose = z.infer<typeof SocialSignInPurposeSchema>;

/** Hex characters in the `state` and the browser binding (256 random bits each). */
export const SOCIAL_SECRET_LENGTH = 64;

/** Longest authorization code accepted (providers issue a few hundred characters at most). */
export const MAX_AUTHORIZATION_CODE_LENGTH = 2048;

/** Longest provider error text echoed back to a sign-in page. */
export const MAX_PROVIDER_ERROR_LENGTH = 512;

/** A 64-hex secret: the `state` a provider echoes back, or the browser binding the starting page keeps. */
const SocialSecretSchema = z
	.string()
	.regex(/^[0-9a-f]+$/u)
	.length(SOCIAL_SECRET_LENGTH);

/** The `state` the provider returns with the code; looked up by its digest. */
export const SocialStateSchema = SocialSecretSchema;

/** The secret the page that started the sign-in keeps (session storage, app memory) and sends with the code. */
export const SocialBindingSchema = SocialSecretSchema;

/** A provider's authorization code. */
export const SocialAuthorizationCodeSchema = z.string().min(1).max(MAX_AUTHORIZATION_CODE_LENGTH);

/**
 * What a provider sends back to the redirect URI (query string, or Apple's form post): the `state`, and either a code
 * or an error (`access_denied` when the person cancels).
 */
export const SocialProviderReturnSchema = z.object({
	state: SocialStateSchema,
	code: SocialAuthorizationCodeSchema.optional(),
	error: z.string().max(MAX_PROVIDER_ERROR_LENGTH).optional(),
});
export type SocialProviderReturn = z.infer<typeof SocialProviderReturnSchema>;
