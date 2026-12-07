// ============================================
// passkeys/browser-passkeys.ts - the browser's half of a passkey ceremony (WebAuthn)
// ============================================
// The API builds the options and verifies the answer (`@kit/passkeys` on the server); the browser
// (`navigator.credentials`, through @simplewebauthn/browser) asks the person's authenticator. What the browser answers
// is parsed with `@kit/passkeys/contracts`' schemas before it is sent, so a browser that answers something unexpected
// fails here, with a reason, rather than at the API. The library's types stay in this file.
//
// The options come from the API as JSON, which never holds an `undefined` value, but the schemas' optional fields are
// typed `T | undefined`; the library's types (exact optional properties) want an absent key instead. The two `…Json`
// functions copy every field across, an optional one only when it is set.
//
// Design: Adapter — between the contract's shapes and the browser library's; SRP — the ceremony and its failure
// reasons, never the words shown to a person (the product's, keyed by `PasskeyBrowserFailure`).

import {
	PasskeyAuthenticationResponseSchema,
	PasskeyRegistrationResponseSchema,
	type PasskeyAuthenticationOptions,
	type PasskeyAuthenticationResponse,
	type PasskeyRegistrationOptions,
	type PasskeyRegistrationResponse,
} from "@kit/passkeys/contracts";
import {
	browserSupportsWebAuthn,
	startAuthentication,
	startRegistration,
	WebAuthnError,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialDescriptorJSON,
	type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

/** One credential the options allow or exclude. */
type CredentialDescriptor = NonNullable<PasskeyAuthenticationOptions["allowCredentials"]>[number];

/**
 * Why the browser's half failed, for the product to put into words.
 *
 * - `cancelled` — the person closed the prompt, or it timed out.
 * - `alreadyRegistered` — this authenticator already holds a passkey for the account.
 * - `unsupportedAuthenticator` — the authenticator cannot make the kind of passkey the options ask for.
 * - `wrongSite` — the page's address does not match the relying party.
 * - `failed` — any other WebAuthn failure.
 */
export type PasskeyBrowserFailure = "cancelled" | "alreadyRegistered" | "unsupportedAuthenticator" | "wrongSite" | "failed";

/**
 * One descriptor as the library takes it.
 *
 * **Design:** SRP — the one copy rule for descriptors (DRY for allow and exclude lists).
 */
function descriptorJson(descriptor: CredentialDescriptor): PublicKeyCredentialDescriptorJSON {
	return { id: descriptor.id, type: descriptor.type, ...(descriptor.transports === undefined ? {} : { transports: descriptor.transports }) };
}

/**
 * The extensions the contract carries (only `credProps`), as the library takes them.
 *
 * **Design:** SRP — the one copy rule for extensions (DRY for both ceremonies).
 */
function extensionsJson(extensions: PasskeyRegistrationOptions["extensions"]): Pick<PublicKeyCredentialCreationOptionsJSON, "extensions"> {
	if (extensions === undefined) {
		return {};
	}
	return { extensions: extensions.credProps === undefined ? {} : { credProps: extensions.credProps } };
}

/**
 * The API's registration options as `navigator.credentials.create()`'s JSON.
 *
 * **How to use:** `startRegistration({ optionsJSON: creationOptionsJson(options) })` — or call
 * {@link createPasskeyCredential}, which does it for you.
 * **Where to use:** only where the library is called directly (a custom ceremony).
 * **Design:** Adapter — contract shape in, library shape out; nothing is added or dropped.
 */
export function creationOptionsJson(options: PasskeyRegistrationOptions): PublicKeyCredentialCreationOptionsJSON {
	const { rp, authenticatorSelection: selection } = options;
	return {
		rp: { name: rp.name, ...(rp.id === undefined ? {} : { id: rp.id }) },
		user: options.user,
		challenge: options.challenge,
		pubKeyCredParams: options.pubKeyCredParams,
		...(options.timeout === undefined ? {} : { timeout: options.timeout }),
		...(options.excludeCredentials === undefined ? {} : { excludeCredentials: options.excludeCredentials.map(descriptorJson) }),
		...(selection === undefined
			? {}
			: {
					authenticatorSelection: {
						...(selection.authenticatorAttachment === undefined ? {} : { authenticatorAttachment: selection.authenticatorAttachment }),
						...(selection.requireResidentKey === undefined ? {} : { requireResidentKey: selection.requireResidentKey }),
						...(selection.residentKey === undefined ? {} : { residentKey: selection.residentKey }),
						...(selection.userVerification === undefined ? {} : { userVerification: selection.userVerification }),
					},
				}),
		...(options.hints === undefined ? {} : { hints: options.hints }),
		...(options.attestation === undefined ? {} : { attestation: options.attestation }),
		...extensionsJson(options.extensions),
	};
}

/**
 * The API's sign-in options as `navigator.credentials.get()`'s JSON.
 *
 * **How to use:** `startAuthentication({ optionsJSON: requestOptionsJson(options) })` — or call
 * {@link getPasskeyAssertion}, which does it for you.
 * **Where to use:** only where the library is called directly (a custom ceremony).
 * **Design:** Adapter — contract shape in, library shape out; nothing is added or dropped.
 */
export function requestOptionsJson(options: PasskeyAuthenticationOptions): PublicKeyCredentialRequestOptionsJSON {
	return {
		challenge: options.challenge,
		...(options.timeout === undefined ? {} : { timeout: options.timeout }),
		...(options.rpId === undefined ? {} : { rpId: options.rpId }),
		...(options.allowCredentials === undefined ? {} : { allowCredentials: options.allowCredentials.map(descriptorJson) }),
		...(options.userVerification === undefined ? {} : { userVerification: options.userVerification }),
		...(options.hints === undefined ? {} : { hints: options.hints }),
		...extensionsJson(options.extensions),
	};
}

/**
 * Whether this browser can run a passkey ceremony at all (WebAuthn is present and the page is a secure context).
 *
 * **How to use:** `if (!passkeysSupported()) hidePasskeyButton();`.
 * **Where to use:** before offering a passkey action (after hydration — the server cannot know).
 * **Design:** SRP — one capability question, so components never touch the library.
 */
export function passkeysSupported(): boolean {
	return browserSupportsWebAuthn();
}

/**
 * Asks the authenticator to create a passkey with the API's options; the new credential, as the API expects it.
 *
 * **How to use:** `const credential = await createPasskeyCredential(options);` then send it to the API's
 * registration-verify endpoint. On failure, `passkeyBrowserFailureOf(error)` says why.
 * **Where to use:** the "add a passkey" action of a security settings page.
 * **Design:** Adapter plus validation at the boundary (R7) — the browser's answer is parsed before it leaves.
 */
export async function createPasskeyCredential(options: PasskeyRegistrationOptions): Promise<PasskeyRegistrationResponse> {
	return PasskeyRegistrationResponseSchema.parse(await startRegistration({ optionsJSON: creationOptionsJson(options) }));
}

/**
 * Asks the authenticator to sign the API's challenge with one of this site's passkeys; the assertion, as the API
 * expects it.
 *
 * **How to use:** `const assertion = await getPasskeyAssertion(options);` then send it to the API's sign-in endpoint.
 * **Where to use:** the passkey button of a sign-in form, and a passkey second-factor step.
 * **Design:** Adapter plus validation at the boundary (R7).
 */
export async function getPasskeyAssertion(options: PasskeyAuthenticationOptions): Promise<PasskeyAuthenticationResponse> {
	return PasskeyAuthenticationResponseSchema.parse(await startAuthentication({ optionsJSON: requestOptionsJson(options) }));
}

/**
 * Why the browser's half failed, or `null` when `error` came from elsewhere (the API, the network).
 *
 * **How to use:** `const failure = passkeyBrowserFailureOf(error); if (failure !== null) show(MESSAGES[failure]);`.
 * **Where to use:** the catch of a ceremony, to tell the person what to do; keep API errors on their own path.
 * **Design:** SRP — classification only, the words are the product's (OCP: new wording needs no change here).
 */
export function passkeyBrowserFailureOf(error: Error): PasskeyBrowserFailure | null {
	// The person closed the prompt, or it timed out: the browser reports both as NotAllowedError.
	if (error.name === "NotAllowedError" || (error instanceof WebAuthnError && error.code === "ERROR_CEREMONY_ABORTED")) {
		return "cancelled";
	}
	if (!(error instanceof WebAuthnError)) {
		return null;
	}
	switch (error.code) {
		case "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED":
			return "alreadyRegistered";
		case "ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT":
		case "ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT":
		case "ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG":
			return "unsupportedAuthenticator";
		case "ERROR_INVALID_DOMAIN":
		case "ERROR_INVALID_RP_ID":
			return "wrongSite";
		default:
			return "failed";
	}
}
