import type { Effect } from "effect";
import type { Signature } from "effect/crypto";
import type { HttpClient } from "effect/http";
import { z } from "zod";

import type { SocialProvider } from "../contracts/index";
import type { SocialSignInError } from "../social-sign-in-errors";
import type { SocialProfile } from "../social-profile";

/** What a provider program needs: an HTTP client (the kit's layer) and signature verification (effect/crypto). */
export type SocialServices = HttpClient.HttpClient | Signature.Signature;

/** A provider program: it fails with a vendor call error or a refused answer. */
export type SocialProgram<TValue> = Effect.Effect<TValue, SocialSignInError, SocialServices>;

/** What goes into a provider's authorization URL. */
export interface SocialAuthorizationRequest {
	/** The one redirect URI registered at the provider (the product's API). */
	readonly redirectUri: string;
	readonly state: string;
	/** The PKCE S256 challenge. */
	readonly codeChallenge: string;
	/** Bound into the ID token by OpenID Connect providers; ignored by plain OAuth ones (GitHub, Facebook). */
	readonly nonce: string;
	/** An email to preselect on the provider's account chooser. */
	readonly loginHint?: string | undefined;
}

/** What the code exchange needs from the stored attempt. */
export interface SocialCodeExchange {
	readonly code: string;
	readonly codeVerifier: string;
	readonly redirectUri: string;
	readonly nonce: string;
}

/**
 * The common token answer of an OAuth 2.0 token endpoint (RFC 6749 §5.1); OpenID Connect adds `id_token`.
 * Unknown fields are dropped.
 */
export const OAuthTokenResponseSchema = z.object({
	access_token: z.string().min(1),
	token_type: z.string(),
	expires_in: z.number().optional(),
	refresh_token: z.string().optional(),
	scope: z.string().optional(),
	id_token: z.string().optional(),
});
export type OAuthTokenResponse = z.infer<typeof OAuthTokenResponseSchema>;

/**
 * One sign-in provider as the product's flow sees it: build the URL that sends the person to the provider, and turn
 * the code that comes back into a verified {@link SocialProfile}.
 *
 * **How to use:** `client.provider("GOOGLE").authorizationUrl({ redirectUri, state, codeChallenge, nonce })`.
 * **Where to use:** implemented by each provider class; read through {@link SocialSignInClient}.
 * **Design:** Strategy — the flow is provider-agnostic and each provider is one implementation (OCP: a sixth provider
 * is a new class); ISP — the two things a sign-in needs, the rest of each provider's API stays on its own class.
 */
export interface SocialSignInProvider {
	readonly provider: SocialProvider;
	/** `true` when the provider posts its answer to the redirect URI as a form (Apple asking for name and email). */
	readonly returnsByFormPost: boolean;
	authorizationUrl(request: SocialAuthorizationRequest): string;
	profileFor(exchange: SocialCodeExchange): SocialProgram<SocialProfile>;
}

/**
 * An authorization URL: the endpoint with the parameters as its query string (absent ones left out).
 *
 * **How to use:** `authorizationUrlOf(GOOGLE_AUTHORIZATION_URL, { client_id, response_type: "code", … })`.
 * **Where to use:** each provider's `authorizationUrl`.
 * **Design:** SRP — one encoding for every provider (DRY).
 */
export function authorizationUrlOf(endpoint: string, parameters: Readonly<Record<string, string | undefined>>): string {
	const url = new URL(endpoint);
	for (const [name, value] of Object.entries(parameters)) {
		if (value !== undefined) {
			url.searchParams.set(name, value);
		}
	}
	return url.toString();
}
