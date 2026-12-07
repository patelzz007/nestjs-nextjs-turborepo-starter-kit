import {
	SocialAuthorizationCodeSchema,
	SocialBindingSchema,
	SocialProviderSchema,
	SocialSignInPurposeSchema,
	SocialStateSchema,
	SOCIAL_PROVIDERS,
	type SocialProvider,
} from "@kit/social-sign-in/contracts";
import { z } from "zod";

import { EpochMsSchema } from "../../../schemas/api/common";
import { PlainMessageResponseSchema } from "../../../schemas/api/message";
import { UuidParamSchema } from "../../../schemas/domain/platform/param-schemas";

/** Longest return URL a phone may ask for (its app scheme, host and path; checked against the allowed schemes). */
const MAX_RETURN_URL_LENGTH = 2048;

/** The path every return URL ends with: the web apps' callback page, and the phone's callback screen. */
export const SOCIAL_CALLBACK_PATH = "auth/social/callback";

/** The providers a deployment may offer (`GOOGLE`, `APPLE`, `MICROSOFT`, `GITHUB`, `FACEBOOK`). */
export { SocialProviderSchema, SOCIAL_PROVIDERS };

/** The secret a starting page keeps until the provider sends the person back (64 hex characters). */
export { SocialBindingSchema };

/** Why a social sign-in was started: to sign in (`SIGN_IN`) or to link a provider to the signed-in account (`LINK`). */
export { SocialSignInPurposeSchema };
export type { SocialSignInPurpose } from "@kit/social-sign-in/contracts";

/** How each provider is named to people (its button, a linked account), on every app. */
export const SOCIAL_PROVIDER_NAMES: Readonly<Record<SocialProvider, string>> = {
	GOOGLE: "Google",
	APPLE: "Apple",
	MICROSOFT: "Microsoft",
	GITHUB: "GitHub",
	FACEBOOK: "Facebook",
};
export type { SocialProvider } from "@kit/social-sign-in/contracts";

/** `GET /auth/social/providers`: the providers this deployment signs in with, in button order. */
export const SocialProvidersResponseSchema = z.object({
	providers: z.array(SocialProviderSchema).max(SOCIAL_PROVIDERS.length),
});

export type SocialProvidersResponse = z.output<typeof SocialProvidersResponseSchema>;

/**
 * `POST /auth/social/start` and `POST /auth/social/link/start`: which provider. A phone also says where to come back to
 * (its own deep link, which the API checks against the allowed app schemes); the web apps come back to their callback
 * page, so they send none.
 */
export const SocialStartSchema = z
	.object({
		provider: SocialProviderSchema,
		returnUrl: z
			.string()
			.max(MAX_RETURN_URL_LENGTH)
			.optional()
			.meta({ description: "The phone app's callback deep link (mobile only)", example: "starter://auth/social/callback" }),
	})
	.strict();

export type SocialStartInput = z.output<typeof SocialStartSchema>;

/** Where to send the person, and the secret the starting page keeps until the provider sends them back. */
export const SocialStartResponseSchema = z.object({
	authorizationUrl: z.url().meta({ description: "Open this URL: the provider's sign-in page" }),
	binding: SocialBindingSchema.meta({ description: "Keep it (session storage, app memory) and send it back with the code" }),
});

export type SocialStartResponse = z.output<typeof SocialStartResponseSchema>;

/** `POST /auth/social/complete` and `POST /auth/social/link/complete`: what came back, and the kept secret. */
export const SocialCompleteSchema = z
	.object({
		state: SocialStateSchema.meta({ description: "The `state` the provider sent back" }),
		code: SocialAuthorizationCodeSchema.meta({ description: "The authorization code the provider sent back" }),
		binding: SocialBindingSchema.meta({ description: "The secret `start` answered" }),
	})
	.strict();

export type SocialCompleteInput = z.output<typeof SocialCompleteSchema>;

/** Longest value read from a provider's redirect (codes and states are far shorter; anything longer is refused as unreadable). */
const MAX_PROVIDER_ANSWER_LENGTH = 4096;

/**
 * What a provider sends to `/auth/social/return` (query string, or Apple's form post), read leniently: providers add
 * their own fields (`scope`, `authuser`, `iss`, Apple's `user`), which are dropped, and the API checks the `state`
 * itself so a malformed answer still ends on the app's callback page rather than an error document.
 */
export const SocialProviderAnswerSchema = z.object({
	state: z.string().max(MAX_PROVIDER_ANSWER_LENGTH).optional(),
	code: z.string().max(MAX_PROVIDER_ANSWER_LENGTH).optional(),
	error: z.string().max(MAX_PROVIDER_ANSWER_LENGTH).optional(),
});

export type SocialProviderAnswer = z.output<typeof SocialProviderAnswerSchema>;

/** One provider account linked to the signed-in account (`GET /auth/social/identities`). */
export const LinkedSocialIdentitySchema = z.object({
	id: z.uuid(),
	provider: SocialProviderSchema,
	/** What the provider last reported; never used to find the account. */
	email: z.string().nullable(),
	displayName: z.string().nullable(),
	linkedAt: EpochMsSchema,
	lastSignInAt: EpochMsSchema.nullable(),
});

export type LinkedSocialIdentity = z.output<typeof LinkedSocialIdentitySchema>;

/** The account's linked identities, oldest link first (at most one per provider account). */
export const LinkedSocialIdentityListSchema = z.object({
	identities: z.array(LinkedSocialIdentitySchema),
});

export type LinkedSocialIdentityList = z.output<typeof LinkedSocialIdentityListSchema>;

/** `DELETE /auth/social/identities/:identityId`. */
export const SocialIdentityPathSchema = z.object({ identityId: UuidParamSchema }).strict();

export type SocialIdentityPathInput = z.output<typeof SocialIdentityPathSchema>;

export const SocialIdentityMessageResponseSchema = PlainMessageResponseSchema;

export type SocialIdentityMessageResponse = z.output<typeof SocialIdentityMessageResponseSchema>;
