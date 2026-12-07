// ============================================
// use-social-sign-in.ts - signing in with a provider account (@kit/social-sign-in)
// ============================================
// Start: the API answers the provider's page and a binding secret; the binding is kept in this app run's memory under
// the attempt's `state`, and the provider's page opens in the browser. Finish: the provider sends the person back to
// the app's deep link (`<scheme>://auth/social/callback?state=&code=`), whose screen hands the kept binding back with
// the code. Signing in answers exactly what a password answers, so the screen hands it to the same step handler as
// every other step. A binding lives only as long as the app run: an app the system closed meanwhile starts again.

import { SOCIAL_CALLBACK_PATH, SOCIAL_PROVIDER_NAMES, type LoginClientResponse, type SocialProvider } from "@workspace/shared";
import * as Linking from "expo-linking";
import * as React from "react";
import { z } from "zod";

import { useApi } from "../../../lib/api-context";

/** The provider buttons' and the callback screen's words, in one place (tests read them here). */
export const SOCIAL_SIGN_IN_COPY = {
	continueWith: (provider: SocialProvider): string => `Continue with ${SOCIAL_PROVIDER_NAMES[provider]}`,
	callbackTitle: "Signing you in",
	completing: "Finishing your sign-in…",
	cancelled: "Sign-in was cancelled. You can try again or sign in another way.",
	expired: "This sign-in expired or was already used. Please start again.",
	restarted: "This sign-in was started before the app restarted. Please start again.",
	providerError: "The provider could not sign you in. Please try again or sign in another way.",
	backToSignIn: "Back to sign in",
};

/**
 * The bindings of sign-ins started in this app run, by `state`, each taken once.
 *
 * **Design:** SRP — the one place a binding is kept; memory only (it never outlives the app run, and nothing on disk
 * can replay it).
 */
export class PendingSocialBindings {
	private readonly _byState = new Map<string, string>();

	/**
	 * Keeps `binding` until the provider sends the person back with `state`.
	 *
	 * **Design:** SRP — one write per started attempt.
	 */
	public keep(state: string, binding: string): void {
		this._byState.set(state, binding);
	}

	/**
	 * The binding kept for `state`, removed as it is read, or `null` when this app run did not start it.
	 *
	 * **Design:** SRP — read-once, so a repeated deep link cannot complete twice.
	 */
	public take(state: string): string | null {
		const binding = this._byState.get(state) ?? null;
		this._byState.delete(state);
		return binding;
	}
}

/** This app run's pending bindings (one for the app). */
export const pendingSocialBindings = new PendingSocialBindings();

/** One query value as given, or nothing when missing or repeated. */
const SingleParamSchema = z.string().trim().min(1).optional().catch(undefined);

/** What the callback deep link was opened with; a missing or repeated parameter is absent. */
export const SocialCallbackParamsSchema = z.object({ state: SingleParamSchema, code: SingleParamSchema, error: SingleParamSchema });

export type SocialCallbackParams = z.output<typeof SocialCallbackParamsSchema>;

/** A callback the app can complete, or why it cannot. */
export type SocialCallbackOutcome =
	| { readonly kind: "complete"; readonly state: string; readonly code: string; readonly binding: string }
	| { readonly kind: "refused"; readonly message: string };

/**
 * What to do with a callback: complete it with the kept binding, or the message to show (cancelled at the provider,
 * expired or replayed, started before the app restarted, an error from the provider).
 *
 * **How to use:** `socialCallbackOutcome(SocialCallbackParamsSchema.parse(params), pendingSocialBindings)`.
 * **Where to use:** the callback screen, once.
 * **Design:** SRP — the decision table in one place, free of React so it is tested exhaustively.
 */
export function socialCallbackOutcome(params: SocialCallbackParams, bindings: PendingSocialBindings): SocialCallbackOutcome {
	if (params.error !== undefined) {
		return {
			kind: "refused",
			message: params.error === "access_denied" ? SOCIAL_SIGN_IN_COPY.cancelled : params.error === "expired" ? SOCIAL_SIGN_IN_COPY.expired : SOCIAL_SIGN_IN_COPY.providerError,
		};
	}
	if (params.state === undefined || params.code === undefined) {
		return { kind: "refused", message: SOCIAL_SIGN_IN_COPY.expired };
	}
	const binding = bindings.take(params.state);
	return binding === null ? { kind: "refused", message: SOCIAL_SIGN_IN_COPY.restarted } : { kind: "complete", state: params.state, code: params.code, binding };
}

/** The `state` in a provider URL's query (none when absent). */
const AuthorizationQuerySchema = z.object({ state: z.string().catch("") }).catch({ state: "" });

/**
 * The `state` the API put in a provider's authorization URL.
 *
 * **How to use:** `stateOf(authorizationUrl)`.
 * **Where to use:** keying the pending binding.
 * **Design:** SRP — read through expo-linking's parser (Hermes' `URL` lacks a full query API).
 */
export function stateOf(authorizationUrl: string): string {
	return AuthorizationQuerySchema.parse(Linking.parse(authorizationUrl).queryParams ?? {}).state;
}

/** What finishing a callback came to: the API's answer for the step handler, or why it was refused. */
export type SocialFinish = { readonly kind: "answer"; readonly response: LoginClientResponse } | { readonly kind: "refused"; readonly message: string };

export interface SocialSignIn {
	/** The providers this deployment offers, in button order (none while loading, on failure, or when none is configured). */
	readonly providers: readonly SocialProvider[];
	/** Starts a sign-in with `provider` and opens its page in the browser. Rejects with the API's error. */
	readonly start: (provider: SocialProvider) => Promise<void>;
	/** Finishes what the provider sent back to the callback deep link. Rejects with the API's error. */
	readonly finish: (params: SocialCallbackParams) => Promise<SocialFinish>;
}

/**
 * Social sign-in on the phone: the offered providers, starting (the browser), and finishing on the callback screen.
 *
 * **How to use:** `const social = useSocialSignIn();` then `await social.start("GOOGLE")`, and on the callback screen
 * `await social.finish(params)`.
 * **Where to use:** the sign-in screen and the social callback screen.
 * **Design:** SRP — the API calls and the kept binding; what each outcome shows is the screen's. The return URL is
 * this build's own deep link (its scheme, or Expo Go's), which the API checks against the allowed schemes.
 */
export function useSocialSignIn(): SocialSignIn {
	const api = useApi();
	const providersQuery = api.auth.socialProviders.useQuery(undefined, { retry: 1 });
	const startSignIn = api.auth.socialStart.useMutation();
	const completeSignIn = api.auth.socialComplete.useMutation();

	const start = React.useCallback(
		async (provider: SocialProvider): Promise<void> => {
			const { data } = await startSignIn.mutateAsync({ provider, returnUrl: Linking.createURL(SOCIAL_CALLBACK_PATH) });
			pendingSocialBindings.keep(stateOf(data.authorizationUrl), data.binding);
			await Linking.openURL(data.authorizationUrl);
		},
		[startSignIn],
	);

	const finish = React.useCallback(
		async (params: SocialCallbackParams): Promise<SocialFinish> => {
			const outcome = socialCallbackOutcome(params, pendingSocialBindings);
			if (outcome.kind === "refused") {
				return outcome;
			}
			const { data } = await completeSignIn.mutateAsync({ state: outcome.state, code: outcome.code, binding: outcome.binding });
			return { kind: "answer", response: data };
		},
		[completeSignIn],
	);

	return { providers: providersQuery.data?.data.providers ?? [], start, finish };
}
