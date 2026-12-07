// ============================================
// token-store.ts - where a token transport keeps its tokens
// ============================================
// A client never stores a token itself: the app injects a provider. A mobile app backs it with its OS secret store
// (Keychain / Keystore through `expo-secure-store`); tests back it with memory. Every method is async because secret
// stores are. What a "token pair" holds is the product's (`TTokens`): an access and a refresh token, plus anything
// else its login answers with.
//
// Design: ISP — the four operations a refresh needs, nothing more; DIP — clients depend on this interface, the app
// supplies the storage; Generics — the stored pair is the product's own type, never re-declared here.

import { z } from "zod";

/**
 * Storage of a token transport's access and refresh tokens.
 *
 * `TTokens` is what a login or a refresh answers with and what `saveTokens` stores (for example
 * `{ accessToken, refreshToken }`).
 */
export interface TokenProvider<TTokens> {
	/** The current access token, or `null` when signed out. */
	getAccessToken(): Promise<string | null>;
	/** The current refresh token, or `null` when signed out. */
	getRefreshToken(): Promise<string | null>;
	/** Replaces the stored tokens (after a login or a refresh rotated them). */
	saveTokens(tokens: TTokens): Promise<void>;
	/** Removes every stored token (the session ended). */
	clearTokens(): Promise<void>;
}

/** A callable, checked by shape (zod checks it is a function without wrapping it). */
const CallableSchema = z.function();

/** The provider's methods are real functions — checked by shape, never assumed. */
const TokenProviderShapeSchema = z.object({
	getAccessToken: CallableSchema,
	getRefreshToken: CallableSchema,
	saveTokens: CallableSchema,
	clearTokens: CallableSchema,
});

/** The message of a value that is not a provider. */
export const TOKEN_PROVIDER_SHAPE_MESSAGE = "must implement getAccessToken, getRefreshToken, saveTokens and clearTokens";

/**
 * A schema that accepts a {@link TokenProvider} of `TTokens`. The object itself passes through untouched, so a class
 * instance keeps its prototype and its methods their `this`.
 *
 * **How to use:** `const TokenProviderSchema = tokenProviderSchema<BodyTokenPair>();` then use it inside the client's
 * config schema (`z.object({ tokenProvider: TokenProviderSchema })`).
 * **Where to use:** validating injected configuration at the boundary (R7), once per product token type.
 * **Design:** Factory — one schema per token type without repeating the shape check (DRY); LSP — any implementation
 * of the interface (class or object) is accepted, none is preferred.
 */
export function tokenProviderSchema<TTokens>(): z.ZodType<TokenProvider<TTokens>> {
	return z.custom<TokenProvider<TTokens>>((value) => TokenProviderShapeSchema.safeParse(value).success, { error: TOKEN_PROVIDER_SHAPE_MESSAGE });
}
