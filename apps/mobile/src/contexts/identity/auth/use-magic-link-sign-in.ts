// ============================================
// use-magic-link-sign-in.ts - signing in with an emailed code (@kit/magic-link)
// ============================================
// The API emails a single-use link and a six-digit code. The link opens the web app; on the phone the person types
// the code. Signing in answers exactly what a password answers, so the screen hands it to the same step handler as
// every other step (a session, a second factor, a new-device code).

import type { LoginClientResponse } from "@workspace/shared";
import * as React from "react";

import { useApi } from "../../../lib/api-context";

/** The email-link screen's words, in one place (tests read them here). */
export const MAGIC_LINK_COPY = {
	openFromSignIn: "Email me a sign-in code",
	requestTitle: "Sign in with email",
	requestDescription: "Enter your account's email and we'll send you a sign-in code. No password needed.",
	send: "Send code",
	codeTitle: "Check your email",
	codeDescription: (email: string): string => `If an account exists for ${email}, we sent a sign-in email. Enter its 6-digit code here — it works once, for 15 minutes.`,
	codeLabel: "Sign-in code",
	signIn: "Sign in",
	differentEmail: "Use a different email",
	backToSignIn: "Back to sign in",
};

export interface MagicLinkSignIn {
	/** Emails a link and a code (the API answers the same whether or not the account exists). */
	readonly requestCode: (email: string) => Promise<void>;
	/** Signs in with the code from the email. Rejects with the API's error. */
	readonly signInWithCode: (email: string, code: string) => Promise<LoginClientResponse>;
	readonly requesting: boolean;
	readonly signingIn: boolean;
}

export function useMagicLinkSignIn(): MagicLinkSignIn {
	const api = useApi();
	const request = api.auth.magicLink.useMutation();
	const redeem = api.auth.magicLinkRedeemCode.useMutation();

	const requestCode = React.useCallback(
		async (email: string): Promise<void> => {
			await request.mutateAsync({ email });
		},
		[request],
	);

	const signInWithCode = React.useCallback(async (email: string, code: string): Promise<LoginClientResponse> => (await redeem.mutateAsync({ email, code })).data, [redeem]);

	return { requestCode, signInWithCode, requesting: request.isPending, signingIn: redeem.isPending };
}
