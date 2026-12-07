import type { CeremonyVerification, ChallengeCheck, PasskeyAccountRef, PasskeyCredentialRef, StoredPasskeyKey } from "@kit/passkeys";
import type {
	PasskeyAppAssociations,
	PasskeyAuthenticationOptions,
	PasskeyAuthenticationResponse,
	PasskeyRegistrationOptions,
	PasskeyRegistrationResponse,
} from "@workspace/shared";

import type { PasskeyAssertion, VerifiedPasskeyCredential } from "../../domain/aggregates/passkey.aggregate";

// The ceremony value types are the kit's own (plan item A-21): one definition in `@kit/passkeys`, re-exported here so
// the identity context keeps importing them from its port. Before, this file repeated all five, free to drift from the
// relying party that actually implements the port. Design: DRY + DIP — the port names the kit's contract types; the
// adapter (`WebAuthnRelyingParty`) is the kit itself.
export type { CeremonyVerification, ChallengeCheck, PasskeyAccountRef, PasskeyCredentialRef, StoredPasskeyKey };

/**
 * The WebAuthn relying party (ADR 080): builds ceremony options and verifies the browser's responses for
 * this deployment's RP ID and allowed origins. Implemented over `@simplewebauthn/server`; the library's
 * types never leave the adapter. Every ceremony requires user verification and resident (discoverable)
 * keys, and asks for attestation "none".
 */
export interface WebAuthnPort {
	/** Options for `navigator.credentials.create()`; the challenge is fresh and random. */
	registrationOptions(account: PasskeyAccountRef, exclude: readonly PasskeyCredentialRef[]): Promise<PasskeyRegistrationOptions>;

	verifyRegistration(response: PasskeyRegistrationResponse, isExpectedChallenge: ChallengeCheck): Promise<CeremonyVerification<VerifiedPasskeyCredential>>;

	/** Options for `navigator.credentials.get()`; an empty `allow` asks for any discoverable passkey of this site. */
	authenticationOptions(allow: readonly PasskeyCredentialRef[]): Promise<PasskeyAuthenticationOptions>;

	verifyAuthentication(response: PasskeyAuthenticationResponse, key: StoredPasskeyKey, isExpectedChallenge: ChallengeCheck): Promise<CeremonyVerification<PasskeyAssertion>>;

	/** The user handle (WebAuthn `user.id`, base64url) the authenticator stores for an account. */
	userHandleOf(userId: string): string;

	/** The native apps allowed to use this relying party's passkeys, as the two `/.well-known/` files state them. */
	appAssociations(): PasskeyAppAssociations;
}
