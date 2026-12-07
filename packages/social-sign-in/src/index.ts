// @kit/social-sign-in — sign in with Google, Apple, Microsoft, GitHub and Facebook (decisions A1, A2, E1).
//
// Effect inside, a Promise façade outside: the generic OAuth 2.0 / OpenID Connect engine (PKCE, state, nonce, ID-token
// verification against the provider's JWKS with effect/jose), each provider's sign-in API, the sign-in attempt and
// linked identity entities with their repository ports, the account-linking rule, the model fragment's security
// declaration and seed builders. Browser code imports only `@kit/social-sign-in/contracts`.

export * from "./contracts/index";
export { pkceChallengeOf, pkcePair, type PkcePair } from "./pkce";
export {
	CorruptSocialSignInAttemptError,
	DEFAULT_SOCIAL_SIGN_IN_TTL_MS,
	SocialSignInAttempt,
	socialSignInSecrets,
	type SocialSignInAttemptStart,
	type SocialSignInAttemptState,
	type SocialSignInSecrets,
} from "./social-sign-in-attempt";
export type { SocialSignInAttemptRepository } from "./social-sign-in-attempt.repository";
export { mayLinkByEmail, SocialIdentity, type LinkCandidateAccount, type SocialIdentityState } from "./social-identity";
export type { SocialIdentityRepository } from "./social-identity.repository";
export type { SocialProfile } from "./social-profile";
export { SocialSignInRejected, socialSignInFailureOf, SocialTokenRejectedError, type SocialSignInError, type SocialTokenRejection } from "./social-sign-in-errors";
export { SocialProviderNotConfiguredError, SocialSignInClient, type SocialSignInApis, type SocialSignInClientOptions } from "./social-sign-in-client";
export {
	authorizationUrlOf,
	OAuthTokenResponseSchema,
	type OAuthTokenResponse,
	type SocialAuthorizationRequest,
	type SocialCodeExchange,
	type SocialProgram,
	type SocialServices,
	type SocialSignInProvider,
} from "./providers/social-sign-in-provider";
export {
	IdTokenVerifier,
	JwksKeySource,
	KEY_SET_REFRESH_COOLDOWN_MS,
	KEY_SET_TTL_MS,
	MAX_ID_TOKEN_LENGTH,
	type IdTokenClaims,
	type IdTokenPolicy,
} from "./providers/id-token-verifier";
export { OidcSignInApi, type OidcEndpoints } from "./providers/oidc-sign-in-api";
export * from "./providers/google";
export * from "./providers/apple";
export * from "./providers/microsoft";
export * from "./providers/github";
export * from "./providers/facebook";
export { SOCIAL_IDENTITY_POLICIES, SOCIAL_SIGN_IN_ATTEMPT_POLICIES, type SocialIdentityPolicy, type SocialSignInAttemptPolicy } from "./security";
export * from "./seed";
