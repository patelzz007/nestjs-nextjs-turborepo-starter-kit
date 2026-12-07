// @kit/passkeys — the WebAuthn relying party (passkey registration, passwordless sign-in, passkey second factor) over
// @simplewebauthn/server, and the ceremony and app-association contracts (`@kit/passkeys/contracts`, browser-safe).

export * from "./contracts/index";
export {
	WebAuthnRelyingParty,
	type CeremonyVerification,
	type ChallengeCheck,
	type PasskeyAccountRef,
	type PasskeyAssertion,
	type PasskeyCredentialRef,
	type RelyingPartySettings,
	type StoredPasskeyKey,
	type VerifiedPasskeyCredential,
} from "./web-authn-relying-party";
