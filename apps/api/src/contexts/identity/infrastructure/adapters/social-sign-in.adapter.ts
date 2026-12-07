import { Logger, type OnModuleDestroy } from "@nestjs/common";
import { API_VERSION_PREFIX, apiRoutes } from "@workspace/shared";

import { VendorCallFailure } from "@kit/effect";
import { SocialSignInClient, SocialSignInRejected, type SocialProfile, type SocialProvider } from "@kit/social-sign-in";
import type { SocialAuthorizationParams, SocialCodeParams, SocialSignInPort } from "../../application/ports/social-sign-in.port";
import { SOCIAL_PROVIDER_NAMES } from "../../application/services/social-provider-names";
import { SocialProviderUnavailableError, SocialProviderUnreachableError } from "../../domain/errors/identity.errors";

/**
 * The redirect URI registered at every provider: this API's `/auth/social/return`, which sends the person back to the
 * app that started the sign-in.
 */
export function socialRedirectUri(apiPublicUrl: string): string {
	return `${apiPublicUrl}${API_VERSION_PREFIX}${apiRoutes.auth.socialReturn}`;
}

/**
 * `@kit/social-sign-in`'s client behind the identity context's port: one redirect URI, the kit's errors as the API's
 * (not configured → 404, provider down → 502, a refused code or token → `null` for the command's one 401).
 */
export class KitSocialSignInAdapter implements SocialSignInPort, OnModuleDestroy {
	private readonly logger: Logger = new Logger(KitSocialSignInAdapter.name);

	public constructor(
		private readonly client: SocialSignInClient,
		private readonly redirectUri: string,
	) {}

	public configuredProviders(): readonly SocialProvider[] {
		return this.client.configured;
	}

	public authorizationUrl(provider: SocialProvider, params: SocialAuthorizationParams): string {
		this.assertConfigured(provider);
		return this.client.authorizationUrl(provider, { ...params, redirectUri: this.redirectUri });
	}

	public async profile(provider: SocialProvider, params: SocialCodeParams): Promise<SocialProfile | null> {
		this.assertConfigured(provider);
		try {
			return await this.client.profile(provider, { ...params, redirectUri: this.redirectUri });
		} catch (error) {
			if (error instanceof SocialSignInRejected) {
				this.logger.warn({ event: "social.sign_in.provider_refused", provider, rejection: error.rejection });
				return null;
			}
			if (error instanceof VendorCallFailure) {
				this.logger.error({ event: "social.sign_in.provider_unreachable", provider, failure: error.code });
				throw new SocialProviderUnreachableError(SOCIAL_PROVIDER_NAMES[provider]);
			}
			throw error;
		}
	}

	public onModuleDestroy(): Promise<void> {
		return this.client.dispose();
	}

	private assertConfigured(provider: SocialProvider): void {
		if (!this.client.configured.includes(provider)) {
			throw new SocialProviderUnavailableError(SOCIAL_PROVIDER_NAMES[provider]);
		}
	}
}
