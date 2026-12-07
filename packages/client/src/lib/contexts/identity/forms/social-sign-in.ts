import { oauthCallbackOutcome, PendingAttemptStore, type OAuthCallback } from "@kit/api-client/auth";
import { SOCIAL_PROVIDER_NAMES, SocialBindingSchema, SocialSignInPurposeSchema, type SocialProvider } from "@workspace/shared";
import { z } from "zod";

import type { BrowserStorage } from "../../../state/browser-storage";

// ============================================
// forms/social-sign-in.ts - this product's social sign-in, on the kit's browser half (@kit/api-client/auth)
// ============================================
// Starting a sign-in answers a binding secret this tab must hand back with the code (so a code sent to someone
// else's browser signs nobody in). It is kept in session storage under the attempt's `state`, for this tab only, and
// taken (read once and removed) when the provider sends the person back. Keeping, taking and deciding what a callback
// means are the kit's (`PendingAttemptStore`, `oauthCallbackOutcome`); this file binds them to this API's attempt
// shape, its `?error=expired` and its words.
//
// Design: DIP — the flow is the kit's abstraction, bound here once; SRP — this product's shape, error code and words.

/**
 * Why a social sign-in was started from this tab — derived from the kit's schema, so the words live in one place.
 *
 * **Design:** DRY — one source of the value set (`SocialSignInPurposeSchema`).
 */
export type SocialPurpose = z.infer<typeof SocialSignInPurposeSchema>;

/** What this tab keeps while the person is at the provider. */
const PendingSocialAttemptSchema = z.object({ binding: SocialBindingSchema, purpose: SocialSignInPurposeSchema });
export type PendingSocialAttempt = z.infer<typeof PendingSocialAttemptSchema>;

/** The session-storage key prefix of a pending attempt (one per `state`). */
const STORAGE_PREFIX = "social-sign-in:";

/** The `error` this API's redirect sends when the provider's answer matched no open attempt (expired or replayed). */
const SOCIAL_RETURN_EXPIRED_ERRORS: readonly string[] = ["expired"];

export const SOCIAL_SIGN_IN_LABELS = {
	continueWith: (provider: SocialProvider): string => `Continue with ${SOCIAL_PROVIDER_NAMES[provider]}`,
	redirecting: (provider: SocialProvider): string => `Opening ${SOCIAL_PROVIDER_NAMES[provider]}...`,
	completing: "Finishing your sign-in...",
	cancelled: "Sign-in was cancelled. You can try again or sign in another way.",
	expired: "This sign-in expired or was already used. Please start again.",
	otherTab: "This sign-in was started in another tab or browser. Please start again from this one.",
	providerError: "The provider could not sign you in. Please try again or sign in another way.",
};

/**
 * The kit's attempt store over `storage`, for this product's attempt shape and key prefix.
 *
 * **Design:** Factory — the one place the store is bound (DRY for keep and take).
 */
function socialAttemptStore(storage: BrowserStorage): PendingAttemptStore<typeof PendingSocialAttemptSchema> {
	return new PendingAttemptStore(PendingSocialAttemptSchema, STORAGE_PREFIX, storage);
}

/**
 * Keeps a started attempt for this tab until the provider sends the person back.
 *
 * **How to use:** `rememberSocialAttempt(browserStorage("session"), oauthStateOf(authorizationUrl), { binding, purpose: "SIGN_IN" })`.
 * **Where to use:** right before leaving for the provider.
 * **Design:** SRP — one write, keyed by the attempt's `state`; DIP — the storage is passed in (tests use their own).
 */
export function rememberSocialAttempt(storage: BrowserStorage, state: string, attempt: PendingSocialAttempt): void {
	socialAttemptStore(storage).remember(state, attempt);
}

/**
 * The attempt this tab started with `state`, removed as it is read (a reload cannot complete it twice), or `null` when
 * this tab did not start it.
 *
 * **How to use:** `const pending = takeSocialAttempt(storage, callback.state);`.
 * **Where to use:** the callback page, once.
 * **Design:** SRP — one read-and-remove; the stored value is validated, never trusted (the kit's store).
 */
export function takeSocialAttempt(storage: BrowserStorage, state: string): PendingSocialAttempt | null {
	return socialAttemptStore(storage).take(state);
}

/** A callback the form can complete, or why it cannot. */
export type SocialCallbackOutcome =
	| { readonly kind: "complete"; readonly state: string; readonly code: string; readonly attempt: PendingSocialAttempt }
	| { readonly kind: "refused"; readonly message: string };

/**
 * What to do with a callback: complete it with this tab's binding, or the message to show (cancelled at the provider,
 * expired or replayed, started in another tab, an error from the provider).
 *
 * **How to use:** `const outcome = socialCallbackOutcome(callback, browserStorage("session"));`.
 * **Where to use:** the sign-in form, when opened on the callback page.
 * **Design:** Adapter — the kit's decision (`oauthCallbackOutcome`) in this product's words; OCP — the decision table
 * is reused unchanged, only the wording is here.
 */
export function socialCallbackOutcome(callback: OAuthCallback, storage: BrowserStorage): SocialCallbackOutcome {
	const outcome = oauthCallbackOutcome(callback, {
		takeAttempt: (state: string): PendingSocialAttempt | null => takeSocialAttempt(storage, state),
		expiredErrors: SOCIAL_RETURN_EXPIRED_ERRORS,
	});
	return outcome.kind === "complete" ? outcome : { kind: "refused", message: SOCIAL_SIGN_IN_LABELS[outcome.reason] };
}
