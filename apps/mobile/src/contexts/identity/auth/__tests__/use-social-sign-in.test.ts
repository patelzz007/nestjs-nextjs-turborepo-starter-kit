import * as Linking from "expo-linking";

import { PendingSocialBindings, SOCIAL_SIGN_IN_COPY, SocialCallbackParamsSchema, socialCallbackOutcome, stateOf } from "../use-social-sign-in";

// expo-linking parses a link against the dev server's address, which Jest has not got: links are read as plain URLs.
jest.mock("expo-linking", () => ({
	...jest.requireActual<object>("expo-linking"),
	parse: jest.fn((url: string): { readonly queryParams: Readonly<Record<string, string>> } => ({ queryParams: Object.fromEntries(new URL(url).searchParams) })),
}));

const STATE = "cd".repeat(32);
const BINDING = "ab".repeat(32);

describe("PendingSocialBindings", () => {
	it("keeps a binding until it is taken, once", () => {
		const bindings = new PendingSocialBindings();
		bindings.keep(STATE, BINDING);

		expect(bindings.take("other")).toBeNull();
		expect(bindings.take(STATE)).toBe(BINDING);
		expect(bindings.take(STATE)).toBeNull();
	});
});

describe("SocialCallbackParamsSchema", () => {
	it("reads single values, trimmed, and drops repeated or blank ones", () => {
		expect(SocialCallbackParamsSchema.parse({ state: " s1 ", code: "c1" })).toEqual({ state: "s1", code: "c1", error: undefined });
		expect(SocialCallbackParamsSchema.parse({ state: ["a", "b"], code: "  ", error: "access_denied" })).toEqual({ state: undefined, code: undefined, error: "access_denied" });
	});
});

describe("socialCallbackOutcome", () => {
	it("completes a callback this app run started, with its kept binding", () => {
		const bindings = new PendingSocialBindings();
		bindings.keep(STATE, BINDING);

		expect(socialCallbackOutcome({ state: STATE, code: "c1", error: undefined }, bindings)).toEqual({ kind: "complete", state: STATE, code: "c1", binding: BINDING });
	});

	it("says why it cannot: cancelled, expired, the provider's error, a missing value, or an app that restarted", () => {
		const bindings = new PendingSocialBindings();
		const refused = (message: string): { readonly kind: "refused"; readonly message: string } => ({ kind: "refused", message });

		expect(socialCallbackOutcome({ state: STATE, code: undefined, error: "access_denied" }, bindings)).toEqual(refused(SOCIAL_SIGN_IN_COPY.cancelled));
		expect(socialCallbackOutcome({ state: undefined, code: undefined, error: "expired" }, bindings)).toEqual(refused(SOCIAL_SIGN_IN_COPY.expired));
		expect(socialCallbackOutcome({ state: STATE, code: undefined, error: "server_error" }, bindings)).toEqual(refused(SOCIAL_SIGN_IN_COPY.providerError));
		expect(socialCallbackOutcome({ state: STATE, code: undefined, error: undefined }, bindings)).toEqual(refused(SOCIAL_SIGN_IN_COPY.expired));
		expect(socialCallbackOutcome({ state: undefined, code: "c1", error: undefined }, bindings)).toEqual(refused(SOCIAL_SIGN_IN_COPY.expired));
		expect(socialCallbackOutcome({ state: STATE, code: "c1", error: undefined }, bindings)).toEqual(refused(SOCIAL_SIGN_IN_COPY.restarted));
	});
});

describe("stateOf", () => {
	it("reads the state the API put in the provider's URL, or nothing", () => {
		expect(stateOf(`https://idp.test/authorize?client_id=x&state=${STATE}`)).toBe(STATE);
		expect(stateOf("https://idp.test/authorize")).toBe("");

		jest.mocked(Linking.parse).mockReturnValueOnce({ scheme: "https", hostname: "idp.test", path: "authorize", queryParams: null });
		expect(stateOf("https://idp.test/authorize")).toBe("");
	});
});

describe("SOCIAL_SIGN_IN_COPY", () => {
	it("names each provider on its button", () => {
		expect(SOCIAL_SIGN_IN_COPY.continueWith("APPLE")).toBe("Continue with Apple");
	});
});
