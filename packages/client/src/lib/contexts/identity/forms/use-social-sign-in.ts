"use client";

// ============================================
// forms/use-social-sign-in.ts - the browser apps' social sign-in calls (@kit/social-sign-in)
// ============================================
// Start: the API answers the provider's page and a binding secret; the binding is kept in this tab's session storage
// under the attempt's `state`, then the tab leaves for the provider. Finish: the provider sends the person to
// `/auth/social/callback`, where the kept binding goes back with the code. A sign-in answers exactly what a password
// answers (the form's own handler knows every outcome); a link (started from the account's security settings) answers
// the linked account.

import { oauthStateOf, type OAuthCallback } from "@kit/api-client/auth";
import type { ApiResponseMeta, LoginClientResponse, SocialProvider, SocialStartResponse } from "@workspace/shared";
import { useCallback } from "react";

import { browserStorage } from "../../../state/browser-storage";
import { useAuth } from "../index";
import { leaveForProvider } from "./leave-for-provider";
import { rememberSocialAttempt, socialCallbackOutcome, type SocialPurpose } from "./social-sign-in";

/** A social sign-in's answer: the response body plus the envelope `meta` it came with. */
export interface SocialLoginAnswer {
	readonly data: LoginClientResponse;
	readonly meta: ApiResponseMeta;
}

/** What finishing a callback came to. */
export type SocialCallbackResult =
	| { readonly kind: "signed-in"; readonly answer: SocialLoginAnswer }
	| { readonly kind: "linked" }
	| { readonly kind: "refused"; readonly message: string };

export interface SocialSignIn {
	/** The providers this deployment offers, in button order (none while loading or when none is configured). */
	readonly providers: readonly SocialProvider[];
	/** Starts a sign-in with `provider` and leaves for its page. */
	readonly start: (provider: SocialProvider) => Promise<void>;
	/** Finishes what the provider sent back to the callback page (once: the kept binding is taken as it is read). */
	readonly finish: (callback: OAuthCallback) => Promise<SocialCallbackResult>;
}

/**
 * Keeps a started attempt's binding for this tab, then leaves for the provider.
 *
 * **Design:** SRP — the one sequence every start ends with (DRY across sign-in and link).
 */
function keepAndLeave(started: SocialStartResponse, purpose: SocialPurpose): void {
	rememberSocialAttempt(browserStorage("session"), oauthStateOf(started.authorizationUrl), { binding: started.binding, purpose });
	leaveForProvider(started.authorizationUrl);
}

/**
 * The providers this deployment offers, in button order; none while loading, on failure, or when none is configured.
 *
 * **How to use:** `const providers = useSocialProviders();`.
 * **Where to use:** wherever provider buttons are shown (the sign-in form, linking from the settings).
 * **Design:** ISP — callers that only show buttons depend on nothing else.
 */
export function useSocialProviders(): readonly SocialProvider[] {
	const { api } = useAuth();
	const providersQuery = api.auth.socialProviders.useQuery(undefined, { retry: 1 });
	return providersQuery.data?.data.providers ?? [];
}

/**
 * Starts linking a provider account to the signed-in account and leaves for the provider's page; the callback page
 * finishes it (`useSocialSignIn().finish`).
 *
 * **How to use:** `const startLink = useSocialLinkStart();` then `await startLink("GITHUB")`.
 * **Where to use:** the account's linked-accounts section.
 * **Design:** ISP — linking needs neither the app's sign-in procedures nor finishing.
 */
export function useSocialLinkStart(): (provider: SocialProvider) => Promise<void> {
	const { api } = useAuth();
	const startLink = api.auth.socialLinkStart.useMutation();
	return useCallback(
		async (provider: SocialProvider): Promise<void> => {
			const { data } = await startLink.mutateAsync({ provider });
			keepAndLeave(data, "LINK");
		},
		[startLink],
	);
}

/**
 * Social sign-in for a browser app: the offered providers, starting, and finishing on the callback page (a sign-in, or
 * a link started from the settings).
 *
 * **How to use:** `const social = useSocialSignIn();` then `social.start("GOOGLE")`, and on the callback page
 * `social.finish(callback)`.
 * **Where to use:** the sign-in form.
 * **Design:** SRP — the API calls and the tab's kept binding; what each outcome shows is the caller's. The app's client
 * type picks the sign-in procedures the way its password sign-in does.
 */
export function useSocialSignIn(): SocialSignIn {
	const { api } = useAuth();
	const providers = useSocialProviders();
	// The app's own `X-Client-Type` travels on every call (F-02), so web, merchant and admin share these procedures.
	const startSignIn = api.auth.socialStart.useMutation();
	const completeSignIn = api.auth.socialComplete.useMutation();
	const completeLink = api.auth.socialLinkComplete.useMutation();

	const start = useCallback(
		async (provider: SocialProvider): Promise<void> => {
			const { data } = await startSignIn.mutateAsync({ provider });
			keepAndLeave(data, "SIGN_IN");
		},
		[startSignIn],
	);

	const finish = useCallback(
		async (callback: OAuthCallback): Promise<SocialCallbackResult> => {
			const outcome = socialCallbackOutcome(callback, browserStorage("session"));
			if (outcome.kind === "refused") {
				return outcome;
			}
			const proof = { state: outcome.state, code: outcome.code, binding: outcome.attempt.binding };
			if (outcome.attempt.purpose === "LINK") {
				await completeLink.mutateAsync(proof);
				return { kind: "linked" };
			}
			return { kind: "signed-in", answer: await completeSignIn.mutateAsync(proof) };
		},
		[completeLink, completeSignIn],
	);

	return { providers, start, finish };
}
