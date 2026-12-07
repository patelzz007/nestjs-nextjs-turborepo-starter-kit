// ============================================
// token-provider.ts - this product's token store: the kit's port, bound to its token pair
// ============================================
// The client never stores a token itself: the app injects a provider. The mobile app backs it with its OS secret
// store (`expo-secure-store`, ADR 029); tests back it with memory. The port and its shape check are
// `@kit/api-client`'s; this file binds them to the pair this API's mobile login and refresh answer with.
//
// Design: DIP — the client depends on the kit's `TokenProvider` abstraction; Generics — bound once, here, to
// `BodyTokenPair`, so no caller repeats the type argument.

import { tokenProviderSchema, type TokenProvider as KitTokenProvider } from "@kit/api-client";

import type { BodyTokenPair } from "./body-token-contract";

/** Storage of the access and refresh tokens of the body token transport (the kit's port, for this API's pair). */
export type TokenProvider = KitTokenProvider<BodyTokenPair>;

/**
 * A {@link TokenProvider}. The object itself passes through untouched (a class instance keeps its prototype and its
 * methods their `this`).
 */
export const TokenProviderSchema = tokenProviderSchema<BodyTokenPair>();
