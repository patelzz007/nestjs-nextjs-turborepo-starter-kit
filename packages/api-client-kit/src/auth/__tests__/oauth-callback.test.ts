import { describe, expect, it, vi } from "vitest";

import { OAUTH_ACCESS_DENIED, oauthCallbackFrom, oauthCallbackOutcome, oauthStateOf, type OAuthCallback } from "../oauth-callback";

interface Attempt {
	readonly binding: string;
}

const ATTEMPT: Attempt = { binding: "b-1" };

function callback(overrides: Partial<OAuthCallback>): OAuthCallback {
	return { state: "s-1", code: "c-1", error: null, ...overrides };
}

describe("oauthCallbackFrom", () => {
	it("reads state, code and error as single trimmed values", () => {
		expect(oauthCallbackFrom({ state: " s-1 ", code: "c-1" })).toEqual({ state: "s-1", code: "c-1", error: null });
		expect(oauthCallbackFrom({ state: "s-1", error: OAUTH_ACCESS_DENIED })).toEqual({ state: "s-1", code: null, error: "access_denied" });
	});

	it("answers undefined when the page carries none of them (opened by hand)", () => {
		expect(oauthCallbackFrom({})).toBeUndefined();
		expect(oauthCallbackFrom({ state: ["a", "b"], code: " " })).toBeUndefined();
	});
});

describe("oauthStateOf", () => {
	it("reads the state the API put in the authorization URL, or an empty string", () => {
		expect(oauthStateOf("https://provider.test/authorize?client_id=x&state=s-9")).toBe("s-9");
		expect(oauthStateOf("https://provider.test/authorize")).toBe("");
	});
});

describe("oauthCallbackOutcome", () => {
	it("completes a callback this tab started, with its attempt", () => {
		const takeAttempt = vi.fn<(state: string) => Attempt | null>().mockReturnValue(ATTEMPT);

		expect(oauthCallbackOutcome(callback({}), { takeAttempt })).toEqual({ kind: "complete", state: "s-1", code: "c-1", attempt: ATTEMPT });
		expect(takeAttempt).toHaveBeenCalledWith("s-1");
	});

	it("refuses a callback another tab started", () => {
		expect(oauthCallbackOutcome(callback({}), { takeAttempt: (): Attempt | null => null })).toEqual({ kind: "refused", reason: "otherTab" });
	});

	it("maps the provider's errors without spending the attempt", () => {
		const takeAttempt = vi.fn<(state: string) => Attempt | null>().mockReturnValue(ATTEMPT);
		const options = { takeAttempt, expiredErrors: ["expired"] };

		expect(oauthCallbackOutcome(callback({ error: OAUTH_ACCESS_DENIED }), options)).toEqual({ kind: "refused", reason: "cancelled" });
		expect(oauthCallbackOutcome(callback({ error: "expired" }), options)).toEqual({ kind: "refused", reason: "expired" });
		expect(oauthCallbackOutcome(callback({ error: "server_error" }), options)).toEqual({ kind: "refused", reason: "providerError" });
		expect(takeAttempt).not.toHaveBeenCalled();
	});

	it("treats every error as the provider's when the product names no expired codes", () => {
		expect(oauthCallbackOutcome(callback({ error: "expired" }), { takeAttempt: (): Attempt => ATTEMPT })).toEqual({ kind: "refused", reason: "providerError" });
	});

	it("calls a callback without a state or a code expired", () => {
		const options = { takeAttempt: (): Attempt => ATTEMPT };

		expect(oauthCallbackOutcome(callback({ state: null }), options)).toEqual({ kind: "refused", reason: "expired" });
		expect(oauthCallbackOutcome(callback({ code: null }), options)).toEqual({ kind: "refused", reason: "expired" });
	});
});
