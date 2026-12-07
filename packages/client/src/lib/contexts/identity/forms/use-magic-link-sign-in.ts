"use client";

// ============================================
// forms/use-magic-link-sign-in.ts - the login form's magic-link calls (@kit/magic-link)
// ============================================
// Ask for a link by email, then sign in with the link's token (the page the email opens) or with its six-digit code
// (typed on another device). Both sign-ins answer exactly what a password answers, so they hand the API's answer to the
// form's own handler, which already knows every outcome (signed in, a second factor, a new-device code, an
// enrollment). The app's client type travels the way its password sign-in sends it.

import type { ApiResponseMeta, LoginClientResponse } from "@workspace/shared";
import { useCallback } from "react";

import { useAuth } from "../index";

/** A sign-in step's answer: the response body plus the envelope `meta` it came with. */
export interface MagicLinkLoginAnswer {
	readonly data: LoginClientResponse;
	readonly meta: ApiResponseMeta;
}

export interface MagicLinkSignIn {
	/** Emails a link and a code (the API answers the same whether or not the account exists). */
	readonly requestLink: (email: string) => Promise<void>;
	/** Signs in with the token of a link this browser opened. */
	readonly redeemToken: (token: string) => Promise<MagicLinkLoginAnswer>;
	/** Signs in with the code from the email. */
	readonly redeemCode: (email: string, code: string) => Promise<MagicLinkLoginAnswer>;
}

export function useMagicLinkSignIn(): MagicLinkSignIn {
	const { api } = useAuth();
	// The app's own `X-Client-Type` travels on every call (F-02), so the link opens the app that asked for it.
	const request = api.auth.magicLink.useMutation();
	const redeem = api.auth.magicLinkRedeem.useMutation();
	const redeemByCode = api.auth.magicLinkRedeemCode.useMutation();

	const requestLink = useCallback(
		async (email: string): Promise<void> => {
			await request.mutateAsync({ email });
		},
		[request],
	);

	const redeemToken = useCallback((token: string): Promise<MagicLinkLoginAnswer> => redeem.mutateAsync({ token }), [redeem]);

	const redeemCode = useCallback((email: string, code: string): Promise<MagicLinkLoginAnswer> => redeemByCode.mutateAsync({ email, code }), [redeemByCode]);

	return { requestLink, redeemToken, redeemCode };
}
