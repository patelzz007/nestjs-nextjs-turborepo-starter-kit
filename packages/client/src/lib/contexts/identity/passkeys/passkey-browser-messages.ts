// ============================================
// passkeys/passkey-browser-messages.ts - what this product tells a person when the browser's half of a passkey fails
// ============================================
// The ceremony itself (`navigator.credentials` through @simplewebauthn/browser) and the classification of its failures
// are `@kit/api-client/passkeys`'. This file owns only the words, keyed by the kit's `PasskeyBrowserFailure`.
//
// Design: SRP — wording only; OCP — the kit's classification is reused as-is, a new message is a new key here.

import { passkeyBrowserFailureOf, type PasskeyBrowserFailure } from "@kit/api-client/passkeys";

/** The message shown for each way the browser's half fails, plus the one for a browser without WebAuthn. */
export const PASSKEY_BROWSER_MESSAGES = {
	cancelled: "The passkey prompt was closed before it finished. Try again when you're ready.",
	alreadyRegistered: "This device already holds a passkey for your account.",
	unsupportedAuthenticator: "This device can't create the kind of passkey this site needs (one that unlocks with your fingerprint, face or PIN).",
	wrongSite: "Passkeys aren't set up for this address. Open the site at its usual address and try again.",
	failed: "Your device couldn't complete the passkey. Try again, or use another sign-in method.",
	unsupportedBrowser: "This browser doesn't support passkeys.",
} satisfies Readonly<Record<PasskeyBrowserFailure | "unsupportedBrowser", string>>;

/**
 * What went wrong in the browser's half, in words a person can act on; `null` when the error came from elsewhere
 * (the API), which the caller reports its own way.
 *
 * **How to use:** `const message = passkeyBrowserErrorMessage(error) ?? apiErrorMessage(error);`.
 * **Where to use:** the catch of a passkey sign-in or registration in the web apps.
 * **Design:** SRP — maps the kit's verdict to this product's words; DIP — depends on the kit's classification, not
 * on the browser library.
 */
export function passkeyBrowserErrorMessage(error: Error): string | null {
	const failure = passkeyBrowserFailureOf(error);
	return failure === null ? null : PASSKEY_BROWSER_MESSAGES[failure];
}
