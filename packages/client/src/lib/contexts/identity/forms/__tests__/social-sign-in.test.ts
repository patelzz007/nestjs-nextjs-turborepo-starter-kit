import type { OAuthCallback } from "@kit/api-client/auth";
import { describe, expect, it } from "vitest";

import type { BrowserStorage } from "../../../../state/browser-storage";
import { rememberSocialAttempt, SOCIAL_SIGN_IN_LABELS, socialCallbackOutcome, takeSocialAttempt, type PendingSocialAttempt } from "../social-sign-in";

const BINDING = "ab".repeat(32);
const STATE = "cd".repeat(32);
const ATTEMPT: PendingSocialAttempt = { binding: BINDING, purpose: "SIGN_IN" };

/** A tab's session storage (TEST-ONLY), kept in a map. */
function memoryStorage(): BrowserStorage & { readonly items: Map<string, string> } {
	const items = new Map<string, string>();
	return {
		items,
		getItem: (key: string): string | null => items.get(key) ?? null,
		setItem: (key: string, value: string): void => {
			items.set(key, value);
		},
		removeItem: (key: string): void => {
			items.delete(key);
		},
	};
}

function callback(overrides: Partial<OAuthCallback>): OAuthCallback {
	return { state: STATE, code: "code-1", error: null, ...overrides };
}

describe("the kept attempt", () => {
	it("is taken once: read and removed, so a reload cannot complete it twice", () => {
		const storage = memoryStorage();
		rememberSocialAttempt(storage, STATE, { binding: BINDING, purpose: "LINK" });

		expect(takeSocialAttempt(storage, STATE)).toEqual({ binding: BINDING, purpose: "LINK" });
		expect(takeSocialAttempt(storage, STATE)).toBeNull();
		expect(storage.items.size).toBe(0);
	});

	it("is none for another state, a value that is not JSON, or one of the wrong shape", () => {
		const storage = memoryStorage();
		rememberSocialAttempt(storage, STATE, ATTEMPT);
		expect(takeSocialAttempt(storage, "other")).toBeNull();

		storage.setItem(`social-sign-in:${STATE}`, "{not json");
		expect(takeSocialAttempt(storage, STATE)).toBeNull();
		storage.setItem(`social-sign-in:${STATE}`, JSON.stringify({ binding: "short", purpose: "SIGN_IN" }));
		expect(takeSocialAttempt(storage, STATE)).toBeNull();
	});
});

describe("socialCallbackOutcome", () => {
	it("completes a callback this tab started, with its kept binding", () => {
		const storage = memoryStorage();
		rememberSocialAttempt(storage, STATE, ATTEMPT);

		expect(socialCallbackOutcome(callback({}), storage)).toEqual({ kind: "complete", state: STATE, code: "code-1", attempt: ATTEMPT });
	});

	it("says why it cannot: cancelled, expired or replayed, another tab, or the provider's error", () => {
		const storage = memoryStorage();

		expect(socialCallbackOutcome(callback({ error: "access_denied" }), storage)).toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.cancelled });
		expect(socialCallbackOutcome(callback({ error: "expired" }), storage)).toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.expired });
		expect(socialCallbackOutcome(callback({ error: "server_error" }), storage)).toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.providerError });
		expect(socialCallbackOutcome(callback({ code: null }), storage)).toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.expired });
		expect(socialCallbackOutcome(callback({ state: null }), storage)).toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.expired });
		expect(socialCallbackOutcome(callback({}), storage)).toEqual({ kind: "refused", message: SOCIAL_SIGN_IN_LABELS.otherTab });
	});
});

describe("SOCIAL_SIGN_IN_LABELS", () => {
	it("names each provider on its button", () => {
		expect(SOCIAL_SIGN_IN_LABELS.continueWith("GITHUB")).toBe("Continue with GitHub");
		expect(SOCIAL_SIGN_IN_LABELS.redirecting("MICROSOFT")).toBe("Opening Microsoft...");
	});
});
