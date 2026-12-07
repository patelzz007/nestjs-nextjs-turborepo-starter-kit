import { WebAuthnError } from "@simplewebauthn/browser";
import { describe, expect, it } from "vitest";

import { PASSKEY_BROWSER_MESSAGES, passkeyBrowserErrorMessage } from "../passkey-browser-messages";

function webAuthnError(code: WebAuthnError["code"]): WebAuthnError {
	return new WebAuthnError({ message: code, code, cause: new Error(code) });
}

describe("passkeyBrowserErrorMessage", () => {
	it("tells the person the prompt was closed, for a dismissed or timed-out prompt", () => {
		expect(passkeyBrowserErrorMessage(Object.assign(new Error("not allowed"), { name: "NotAllowedError" }))).toBe(PASSKEY_BROWSER_MESSAGES.cancelled);
	});

	it("words each browser failure the kit classifies", () => {
		expect(passkeyBrowserErrorMessage(webAuthnError("ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"))).toBe(PASSKEY_BROWSER_MESSAGES.alreadyRegistered);
		expect(passkeyBrowserErrorMessage(webAuthnError("ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT"))).toBe(PASSKEY_BROWSER_MESSAGES.unsupportedAuthenticator);
		expect(passkeyBrowserErrorMessage(webAuthnError("ERROR_INVALID_RP_ID"))).toBe(PASSKEY_BROWSER_MESSAGES.wrongSite);
		expect(passkeyBrowserErrorMessage(webAuthnError("ERROR_AUTHENTICATOR_GENERAL_ERROR"))).toBe(PASSKEY_BROWSER_MESSAGES.failed);
	});

	it("leaves any other error (the API's) to the caller", () => {
		expect(passkeyBrowserErrorMessage(new Error("Invalid credentials"))).toBeNull();
	});
});
