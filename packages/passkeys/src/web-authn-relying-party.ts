import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationExtensionsClientOutputs,
	type AuthenticationResponseJSON,
	type CredentialDeviceType,
	type RegistrationResponseJSON,
} from "@simplewebauthn/server";

import {
	ANDROID_LOGIN_CREDENTIALS_RELATION,
	PasskeyAuthenticationOptionsSchema,
	PasskeyRegistrationOptionsSchema,
	type PasskeyAppAssociations,
	type PasskeyAuthenticationOptions,
	type PasskeyAuthenticationResponse,
	type PasskeyDeviceType,
	type PasskeyRegistrationOptions,
	type PasskeyRegistrationResponse,
	type PasskeyTransport,
} from "./contracts/index";

/** A credential named in a ceremony's `excludeCredentials` / `allowCredentials`. */
export interface PasskeyCredentialRef {
	readonly credentialId: string;
	readonly transports: readonly PasskeyTransport[];
}

/** The account a passkey is created for, as the authenticator shows it in its account picker. */
export interface PasskeyAccountRef {
	readonly userId: string;
	/** The sign-in name (the email address). */
	readonly userName: string;
	readonly displayName: string;
}

/** The stored key an assertion is verified against. */
export interface StoredPasskeyKey extends PasskeyCredentialRef {
	/** The COSE public key, base64url. */
	readonly publicKey: string;
	readonly counter: number;
}

/** A newly registered credential, ready to store. */
export interface VerifiedPasskeyCredential {
	readonly credentialId: string;
	/** The COSE public key, base64url. */
	readonly publicKey: string;
	readonly counter: number;
	readonly transports: readonly PasskeyTransport[];
	readonly deviceType: PasskeyDeviceType;
	readonly backedUp: boolean;
	readonly aaguid: string;
}

/** What a verified sign-in changes on the stored key. */
export interface PasskeyAssertion {
	readonly newCounter: number;
	readonly backedUp: boolean;
}

/** Whether `challenge` (base64url, as the browser signed it) is the one the ceremony stored. */
export type ChallengeCheck = (challenge: string) => boolean;

/** A verification outcome: the verified value, or why it failed (for the log only — never sent to the client). */
export type CeremonyVerification<TVerified> = { readonly verified: true; readonly value: TVerified } | { readonly verified: false; readonly reason: string };

/** The relying party one deployment is, and the native apps that share its passkeys. */
export interface RelyingPartySettings {
	/** The RP ID: the registrable domain passkeys are bound to (`acme.test`). */
	readonly rpId: string;
	readonly rpName: string;
	/** Every origin a ceremony may come from (`https://acme.test`, `https://admin.acme.test`, an Android `android:apk-key-hash:` origin). */
	readonly origins: readonly string[];
	/** How long a ceremony's challenge lives, in ms (the browser's timeout). */
	readonly challengeTtlMs: number;
	readonly androidApp: { readonly packageName: string; readonly certFingerprints: readonly string[] } | null;
	/** `TEAMID.bundle.id` of each iOS app. */
	readonly appleAppIds: readonly string[];
}

/** Every passkey is discoverable (a passwordless sign-in names no account) and proves user verification. */
const AUTHENTICATOR_SELECTION = { residentKey: "required", userVerification: "required" } satisfies PasskeyRegistrationOptions["authenticatorSelection"];

/** The reason given when the library's error carries no message. */
const LIBRARY_REFUSAL = "the library refused the response";

const DEVICE_TYPE: Readonly<Record<CredentialDeviceType, PasskeyDeviceType>> = { singleDevice: "SINGLE_DEVICE", multiDevice: "MULTI_DEVICE" };

/**
 * Only the present optional fields: the library's JSON types forbid an explicit `undefined`.
 *
 * **Design:** SRP — one translation to the library's type.
 */
function extensionResultsOf(results: PasskeyRegistrationResponse["clientExtensionResults"]): AuthenticationExtensionsClientOutputs {
	const { credProps } = results;
	if (credProps === undefined) {
		return {};
	}
	return { credProps: credProps.rk === undefined ? {} : { rk: credProps.rk } };
}

/**
 * A validated registration response in the library's shape.
 *
 * **Design:** SRP — one translation to the library's type.
 */
function registrationJsonOf(credential: PasskeyRegistrationResponse): RegistrationResponseJSON {
	const { authenticatorData, transports, publicKeyAlgorithm, publicKey, ...required } = credential.response;
	return {
		id: credential.id,
		rawId: credential.rawId,
		type: credential.type,
		clientExtensionResults: extensionResultsOf(credential.clientExtensionResults),
		...(credential.authenticatorAttachment === undefined ? {} : { authenticatorAttachment: credential.authenticatorAttachment }),
		response: {
			...required,
			...(authenticatorData === undefined ? {} : { authenticatorData }),
			...(transports === undefined ? {} : { transports }),
			...(publicKeyAlgorithm === undefined ? {} : { publicKeyAlgorithm }),
			...(publicKey === undefined ? {} : { publicKey }),
		},
	};
}

/**
 * A validated assertion in the library's shape.
 *
 * **Design:** SRP — one translation to the library's type.
 */
function authenticationJsonOf(assertion: PasskeyAuthenticationResponse): AuthenticationResponseJSON {
	const { userHandle, ...required } = assertion.response;
	return {
		id: assertion.id,
		rawId: assertion.rawId,
		type: assertion.type,
		clientExtensionResults: extensionResultsOf(assertion.clientExtensionResults),
		...(assertion.authenticatorAttachment === undefined ? {} : { authenticatorAttachment: assertion.authenticatorAttachment }),
		response: { ...required, ...(userHandle === undefined ? {} : { userHandle }) },
	};
}

/**
 * Credential refs as the library's descriptors.
 *
 * **Design:** SRP — one translation.
 */
function descriptorsOf(credentials: readonly PasskeyCredentialRef[]): { id: string; transports: PasskeyTransport[] }[] {
	return credentials.map((credential: PasskeyCredentialRef) => ({ id: credential.credentialId, transports: [...credential.transports] }));
}

/**
 * The WebAuthn relying party over `@simplewebauthn/server`: builds the two ceremonies' options and verifies the
 * browser's answers for one RP ID and its allowed origins. Options always ask for a discoverable credential with user
 * verification and attestation "none"; verification pins the RP ID and origins and requires user verification. A
 * failed verification (the library throws) becomes `{ verified: false, reason }` — reported to `onRejected` for the
 * log, never answered to the client.
 *
 * **How to use:** `const rp = new WebAuthnRelyingParty(settings);` then `rp.registrationOptions(account, existing)`,
 * `rp.verifyRegistration(response, (challenge) => challenge === stored)`, `rp.authenticationOptions([])`,
 * `rp.verifyAuthentication(assertion, storedKey, check)`; serve `rp.appAssociations()` at `/.well-known/`.
 * **Where to use:** a product's passkey registration, passwordless sign-in and passkey second factor.
 * **Design:** Adapter — the library's types never leave the class (DIP for products); SRP — ceremonies only (storing
 * challenges and keys is the product's); OCP — settings and the rejection reporter are injected.
 */
export class WebAuthnRelyingParty {
	/**
	 * Keeps the settings and the reporter of rejected ceremonies.
	 *
	 * **How to use:** `new WebAuthnRelyingParty(settings, (ceremony, reason) => log.warn(…))`.
	 * **Where to use:** once per deployment.
	 * **Design:** DIP — both are injected.
	 */
	public constructor(
		private readonly _settings: RelyingPartySettings,
		private readonly _onRejected: (ceremony: "registration" | "authentication", reason: string) => void = (): void => undefined,
	) {}

	/**
	 * Options for `navigator.credentials.create()`, with a fresh random challenge; existing passkeys are excluded.
	 *
	 * **How to use:** `await rp.registrationOptions({ userId, userName, displayName }, existing)`; store `.challenge`.
	 * **Where to use:** starting a passkey registration.
	 * **Design:** Adapter — the library's options, validated by the contract schema.
	 */
	public async registrationOptions(account: PasskeyAccountRef, exclude: readonly PasskeyCredentialRef[]): Promise<PasskeyRegistrationOptions> {
		const options = await generateRegistrationOptions({
			rpName: this._settings.rpName,
			rpID: this._settings.rpId,
			userName: account.userName,
			userDisplayName: account.displayName,
			userID: new Uint8Array(Buffer.from(account.userId, "utf8")),
			timeout: this._settings.challengeTtlMs,
			attestationType: "none",
			excludeCredentials: descriptorsOf(exclude),
			authenticatorSelection: AUTHENTICATOR_SELECTION,
		});
		return PasskeyRegistrationOptionsSchema.parse(options);
	}

	/**
	 * Verifies a registration response against the stored challenge, this RP ID and the allowed origins.
	 *
	 * **How to use:** `const result = await rp.verifyRegistration(response, (c) => c === stored); if (result.verified) save(result.value);`.
	 * **Where to use:** completing a passkey registration.
	 * **Design:** Adapter — a thrown library error becomes a reason.
	 */
	public async verifyRegistration(response: PasskeyRegistrationResponse, isExpectedChallenge: ChallengeCheck): Promise<CeremonyVerification<VerifiedPasskeyCredential>> {
		try {
			const verification = await verifyRegistrationResponse({
				response: registrationJsonOf(response),
				expectedChallenge: isExpectedChallenge,
				expectedOrigin: [...this._settings.origins],
				expectedRPID: this._settings.rpId,
				requireUserVerification: true,
			});
			if (!verification.verified) {
				return this.rejected("registration", "registration response did not verify");
			}
			const info = verification.registrationInfo;
			return {
				verified: true,
				value: {
					credentialId: info.credential.id,
					publicKey: Buffer.from(info.credential.publicKey).toString("base64url"),
					counter: info.credential.counter,
					// The library echoes the response's transports, which the request schema already reduced to known ones.
					transports: [...(response.response.transports ?? [])],
					deviceType: DEVICE_TYPE[info.credentialDeviceType],
					backedUp: info.credentialBackedUp,
					aaguid: info.aaguid,
				},
			};
		} catch (error: unknown) {
			// Only an Error's own message is kept: anything else thrown is never stringified.
			return this.rejected("registration", error instanceof Error && error.message.length > 0 ? error.message : LIBRARY_REFUSAL);
		}
	}

	/**
	 * Options for `navigator.credentials.get()`; an empty `allow` asks for any discoverable passkey of this site.
	 *
	 * **How to use:** `await rp.authenticationOptions([])`; store `.challenge`.
	 * **Where to use:** starting a passkey sign-in or second factor.
	 * **Design:** Adapter — the library's options, validated by the contract schema.
	 */
	public async authenticationOptions(allow: readonly PasskeyCredentialRef[]): Promise<PasskeyAuthenticationOptions> {
		const options = await generateAuthenticationOptions({
			rpID: this._settings.rpId,
			allowCredentials: descriptorsOf(allow),
			timeout: this._settings.challengeTtlMs,
			userVerification: "required",
		});
		return PasskeyAuthenticationOptionsSchema.parse(options);
	}

	/**
	 * Verifies an assertion against the stored key, the stored challenge, this RP ID and the allowed origins.
	 *
	 * **How to use:** `const result = await rp.verifyAuthentication(assertion, key, check); if (result.verified) bump(result.value.newCounter);`.
	 * **Where to use:** completing a passkey sign-in or second factor.
	 * **Design:** Adapter — a thrown library error becomes a reason.
	 */
	public async verifyAuthentication(
		response: PasskeyAuthenticationResponse,
		key: StoredPasskeyKey,
		isExpectedChallenge: ChallengeCheck,
	): Promise<CeremonyVerification<PasskeyAssertion>> {
		try {
			const verification = await verifyAuthenticationResponse({
				response: authenticationJsonOf(response),
				expectedChallenge: isExpectedChallenge,
				expectedOrigin: [...this._settings.origins],
				expectedRPID: this._settings.rpId,
				credential: { id: key.credentialId, publicKey: new Uint8Array(Buffer.from(key.publicKey, "base64url")), counter: key.counter, transports: [...key.transports] },
				requireUserVerification: true,
			});
			if (!verification.verified) {
				return this.rejected("authentication", "authentication response did not verify");
			}
			return { verified: true, value: { newCounter: verification.authenticationInfo.newCounter, backedUp: verification.authenticationInfo.credentialBackedUp } };
		} catch (error: unknown) {
			// Only an Error's own message is kept: anything else thrown is never stringified.
			return this.rejected("authentication", error instanceof Error && error.message.length > 0 ? error.message : LIBRARY_REFUSAL);
		}
	}

	/**
	 * The user handle (WebAuthn `user.id`, base64url) the authenticator stores for an account.
	 *
	 * **How to use:** `rp.userHandleOf(userId)`; compare with an assertion's `userHandle` to find the account.
	 * **Where to use:** passwordless sign-in.
	 * **Design:** SRP — the one encoding the options also use.
	 */
	public userHandleOf(userId: string): string {
		return Buffer.from(userId, "utf8").toString("base64url");
	}

	/**
	 * The native apps allowed to use this relying party's passkeys, as the two `/.well-known/` files state them.
	 *
	 * **How to use:** serve `assetLinks` at `/.well-known/assetlinks.json` and `appleAppSiteAssociation` at
	 * `/.well-known/apple-app-site-association` on the RP ID's host.
	 * **Where to use:** the web app's well-known routes.
	 * **Design:** SRP — derived from the settings only.
	 */
	public appAssociations(): PasskeyAppAssociations {
		const { androidApp, appleAppIds } = this._settings;
		return {
			assetLinks:
				androidApp === null
					? []
					: [
							{
								relation: [ANDROID_LOGIN_CREDENTIALS_RELATION],
								target: { namespace: "android_app", package_name: androidApp.packageName, sha256_cert_fingerprints: [...androidApp.certFingerprints] },
							},
						],
			appleAppSiteAssociation: { webcredentials: { apps: [...appleAppIds] } },
		};
	}

	/**
	 * A rejected ceremony: reported, and answered with its reason.
	 *
	 * **Design:** SRP — one reporting path for every rejection.
	 */
	private rejected(ceremony: "registration" | "authentication", reason: string): { readonly verified: false; readonly reason: string } {
		this._onRejected(ceremony, reason);
		return { verified: false, reason };
	}
}
