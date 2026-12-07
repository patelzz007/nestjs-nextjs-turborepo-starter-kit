import { expiryToMilliseconds as parseExpiryToMilliseconds } from "@kit/auth-session";
import { MagicLinkIssuer } from "@kit/magic-link";
import { BcryptPasswordHasher } from "@kit/password";
import { SocialSignInClient } from "@kit/social-sign-in";
import { SocialReturnUrls } from "../../application/services/social-return-urls";
import { KitSocialSignInAdapter, socialRedirectUri } from "./social-sign-in.adapter";
import type { TypedConfigService } from "../../../../config/typed-config.service";
import type { IdentitySettings } from "../../application/ports/identity-settings.port";

/** The identity rules' configuration, read once from the validated config. */
export function identitySettingsFrom(config: TypedConfigService): IdentitySettings {
	return {
		mfaEnrollmentGraceMs: config.mfa.enrollmentDeadlineMs,
		mfaRecoveryDelayMs: config.mfa.recoveryDelayMs,
		mfaStepUpTtlMs: config.mfa.stepUpTtlMs,
		loginVerificationMode: config.auth.loginVerificationMode,
		sessionLifetimeMs: parseExpiryToMilliseconds(config.auth.jwtRefreshExpiry),
		twoFactorIssuer: config.auth.twoFactorIssuer,
	};
}

/** `@kit/magic-link`'s issuer: codes hashed with the configured bcrypt cost, links valid for the kit's 15 minutes. */
export function magicLinkIssuerFrom(config: Pick<TypedConfigService, "auth">): MagicLinkIssuer {
	return new MagicLinkIssuer(new BcryptPasswordHasher(config.auth.bcryptSaltRounds));
}

/** `@kit/social-sign-in`'s client over the configured providers, returning to this API's `/auth/social/return`. */
export function socialSignInFrom(config: Pick<TypedConfigService, "socialSignIn" | "http">): KitSocialSignInAdapter {
	return new KitSocialSignInAdapter(new SocialSignInClient(config.socialSignIn.providers), socialRedirectUri(config.http.publicUrl));
}

/** Where social sign-ins return: each browser app's callback page, or a phone's deep link on an allowed scheme. */
export function socialReturnUrlsFrom(config: Pick<TypedConfigService, "socialSignIn" | "resolveClientAppUrl">): SocialReturnUrls {
	return new SocialReturnUrls({
		clientAppUrl: (clientType: string | undefined): string => config.resolveClientAppUrl(clientType),
		mobileSchemes: config.socialSignIn.mobileReturnSchemes,
	});
}
