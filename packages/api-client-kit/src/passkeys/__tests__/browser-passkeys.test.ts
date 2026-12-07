import type { PasskeyAuthenticationOptions, PasskeyRegistrationOptions } from "@kit/passkeys/contracts";
import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createPasskeyCredential, creationOptionsJson, getPasskeyAssertion, passkeyBrowserFailureOf, passkeysSupported, requestOptionsJson } from "../browser-passkeys";

// The browser library talks to `navigator.credentials`, which a test has no authenticator behind: its three calls are
// stood in for, its error class is the real one.
vi.mock(import("@simplewebauthn/browser"), async (importOriginal) => ({
	...(await importOriginal()),
	browserSupportsWebAuthn: vi.fn<() => boolean>(),
	startRegistration: vi.fn<typeof startRegistration>(),
	startAuthentication: vi.fn<typeof startAuthentication>(),
}));

afterEach(() => {
	vi.resetAllMocks();
});

function webAuthnError(code: WebAuthnError["code"]): WebAuthnError {
	return new WebAuthnError({ message: code, code, cause: new Error(code) });
}

const REGISTRATION_OPTIONS: PasskeyRegistrationOptions = {
	rp: { name: "Starter" },
	user: { id: "dXNlcg", name: "a@example.com", displayName: "A" },
	challenge: "Y2hhbGxlbmdl",
	pubKeyCredParams: [{ type: "public-key", alg: -7 }],
};

describe("passkeyBrowserFailureOf", () => {
	it("calls a dismissed or timed-out prompt and an aborted ceremony `cancelled`", () => {
		expect(passkeyBrowserFailureOf(Object.assign(new Error("not allowed"), { name: "NotAllowedError" }))).toBe("cancelled");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_CEREMONY_ABORTED"))).toBe("cancelled");
	});

	it("names what the device or the address got wrong", () => {
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"))).toBe("alreadyRegistered");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT"))).toBe("unsupportedAuthenticator");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT"))).toBe("unsupportedAuthenticator");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG"))).toBe("unsupportedAuthenticator");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_INVALID_RP_ID"))).toBe("wrongSite");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_INVALID_DOMAIN"))).toBe("wrongSite");
		expect(passkeyBrowserFailureOf(webAuthnError("ERROR_AUTHENTICATOR_GENERAL_ERROR"))).toBe("failed");
	});

	it("leaves any other error (the API's) to the caller", () => {
		expect(passkeyBrowserFailureOf(new Error("Invalid credentials"))).toBeNull();
	});
});

describe("the ceremonies", () => {
	it("answers whether the browser supports WebAuthn, as the library sees it", () => {
		vi.mocked(browserSupportsWebAuthn).mockReturnValueOnce(true).mockReturnValueOnce(false);

		expect(passkeysSupported()).toBe(true);
		expect(passkeysSupported()).toBe(false);
	});

	it("creates a credential with the options as JSON and hands back the parsed answer", async () => {
		const answer = {
			id: "Y3JlZA",
			rawId: "Y3JlZA",
			type: "public-key",
			response: { clientDataJSON: "Y2xpZW50", attestationObject: "YXR0ZXN0", transports: ["internal"] },
			clientExtensionResults: {},
		} satisfies Awaited<ReturnType<typeof startRegistration>>;
		vi.mocked(startRegistration).mockResolvedValueOnce(answer);

		await expect(createPasskeyCredential(REGISTRATION_OPTIONS)).resolves.toMatchObject({ id: "Y3JlZA", type: "public-key" });
		expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: creationOptionsJson(REGISTRATION_OPTIONS) });
	});

	it("refuses a browser answer that breaks the contract instead of sending it", async () => {
		vi.mocked(startRegistration).mockResolvedValueOnce({
			id: "",
			rawId: "",
			type: "public-key",
			response: { clientDataJSON: "", attestationObject: "" },
			clientExtensionResults: {},
		});

		await expect(createPasskeyCredential(REGISTRATION_OPTIONS)).rejects.toThrow();
	});

	it("signs the challenge with the options as JSON and hands back the parsed assertion", async () => {
		const assertion = {
			id: "Y3JlZA",
			rawId: "Y3JlZA",
			type: "public-key",
			response: { clientDataJSON: "Y2xpZW50", authenticatorData: "YXV0aA", signature: "c2ln" },
			clientExtensionResults: {},
		} satisfies Awaited<ReturnType<typeof startAuthentication>>;
		vi.mocked(startAuthentication).mockResolvedValueOnce(assertion);

		await expect(getPasskeyAssertion({ challenge: "Y2hhbGxlbmdl" })).resolves.toMatchObject({ id: "Y3JlZA" });
		expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: "Y2hhbGxlbmdl" } });
	});
});

describe("the options as the browser takes them", () => {
	it("copies every set field of the registration options and leaves the unset ones out", () => {
		const options: PasskeyRegistrationOptions = {
			rp: { name: "Starter", id: undefined },
			user: { id: "dXNlcg", name: "a@example.com", displayName: "A" },
			challenge: "Y2hhbGxlbmdl",
			pubKeyCredParams: [{ type: "public-key", alg: -7 }],
			timeout: 300_000,
			excludeCredentials: [{ id: "Y3JlZA", type: "public-key", transports: undefined }],
			authenticatorSelection: { residentKey: "required", userVerification: "required", authenticatorAttachment: undefined },
			attestation: "none",
			extensions: { credProps: true },
		};

		const json = creationOptionsJson(options);

		expect(json).toStrictEqual({
			rp: { name: "Starter" },
			user: { id: "dXNlcg", name: "a@example.com", displayName: "A" },
			challenge: "Y2hhbGxlbmdl",
			pubKeyCredParams: [{ type: "public-key", alg: -7 }],
			timeout: 300_000,
			excludeCredentials: [{ id: "Y3JlZA", type: "public-key" }],
			authenticatorSelection: { residentKey: "required", userVerification: "required" },
			attestation: "none",
			extensions: { credProps: true },
		});
	});

	it("copies the fields the first case leaves unset, and leaves out a missing selection and extensions", () => {
		const full: PasskeyRegistrationOptions = {
			rp: { name: "Starter", id: "example.test" },
			user: { id: "dXNlcg", name: "a@example.com", displayName: "A" },
			challenge: "Y2hhbGxlbmdl",
			pubKeyCredParams: [{ type: "public-key", alg: -7 }],
			excludeCredentials: [{ id: "Y3JlZA", type: "public-key", transports: ["internal"] }],
			authenticatorSelection: { authenticatorAttachment: "platform", requireResidentKey: true },
			hints: ["client-device"],
			extensions: {},
		};
		expect(creationOptionsJson(full)).toStrictEqual({
			rp: { name: "Starter", id: "example.test" },
			user: { id: "dXNlcg", name: "a@example.com", displayName: "A" },
			challenge: "Y2hhbGxlbmdl",
			pubKeyCredParams: [{ type: "public-key", alg: -7 }],
			excludeCredentials: [{ id: "Y3JlZA", type: "public-key", transports: ["internal"] }],
			authenticatorSelection: { authenticatorAttachment: "platform", requireResidentKey: true },
			hints: ["client-device"],
			extensions: {},
		});

		const bare: PasskeyRegistrationOptions = { rp: { name: "Starter" }, user: full.user, challenge: "Y2hhbGxlbmdl", pubKeyCredParams: [] };
		expect(creationOptionsJson(bare)).toStrictEqual({ rp: { name: "Starter" }, user: full.user, challenge: "Y2hhbGxlbmdl", pubKeyCredParams: [] });
	});

	it("leaves every unset sign-in option out", () => {
		expect(requestOptionsJson({ challenge: "Y2hhbGxlbmdl" })).toStrictEqual({ challenge: "Y2hhbGxlbmdl" });
		expect(
			requestOptionsJson({
				challenge: "Y2hhbGxlbmdl",
				timeout: 60_000,
				userVerification: "required",
				hints: ["security-key"],
				allowCredentials: [],
				extensions: { credProps: false },
			}),
		).toStrictEqual({
			challenge: "Y2hhbGxlbmdl",
			timeout: 60_000,
			userVerification: "required",
			hints: ["security-key"],
			allowCredentials: [],
			extensions: { credProps: false },
		});
	});

	it("copies the sign-in options the same way", () => {
		const options: PasskeyAuthenticationOptions = {
			challenge: "Y2hhbGxlbmdl",
			rpId: "localhost",
			allowCredentials: [{ id: "Y3JlZA", type: "public-key", transports: ["internal", "hybrid"] }],
			userVerification: "required",
			timeout: undefined,
			extensions: undefined,
		};

		expect(requestOptionsJson(options)).toStrictEqual({
			challenge: "Y2hhbGxlbmdl",
			rpId: "localhost",
			allowCredentials: [{ id: "Y3JlZA", type: "public-key", transports: ["internal", "hybrid"] }],
			userVerification: "required",
		});
	});
});
