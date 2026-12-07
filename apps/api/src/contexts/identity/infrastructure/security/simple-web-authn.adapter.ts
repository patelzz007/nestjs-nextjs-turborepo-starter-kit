import { Inject, Injectable, Logger } from "@nestjs/common";
import { WebAuthnRelyingParty } from "@kit/passkeys";
import type {
	PasskeyAppAssociations,
	PasskeyAuthenticationOptions,
	PasskeyAuthenticationResponse,
	PasskeyRegistrationOptions,
	PasskeyRegistrationResponse,
} from "@workspace/shared";

import { TypedConfigService } from "../../../../config/typed-config.service";
import type { PasskeyAssertion, VerifiedPasskeyCredential } from "../../domain/aggregates/passkey.aggregate";
import { WEB_AUTHN_CHALLENGE_TTL_MS } from "../../domain/aggregates/web-authn-challenge.aggregate";
import type { CeremonyVerification, ChallengeCheck, PasskeyAccountRef, PasskeyCredentialRef, StoredPasskeyKey, WebAuthnPort } from "../../application/ports/web-authn.port";

/**
 * The WebAuthn relying party (ADR 080) through `@kit/passkeys`, for this deployment's `config.passkeys`. Options
 * always ask for a discoverable credential with user verification and attestation "none"; verification pins the RP
 * ID and the allowed origins. A failed verification becomes `{ verified: false, reason }` — the reason is logged,
 * never answered.
 */
@Injectable()
export class SimpleWebAuthnAdapter implements WebAuthnPort {
	private readonly logger: Logger = new Logger(SimpleWebAuthnAdapter.name);
	private readonly relyingParty: WebAuthnRelyingParty;

	public constructor(@Inject(TypedConfigService) config: Pick<TypedConfigService, "passkeys">) {
		this.relyingParty = new WebAuthnRelyingParty({ ...config.passkeys, challengeTtlMs: WEB_AUTHN_CHALLENGE_TTL_MS }, (ceremony, reason): void => {
			this.logger.warn({ event: "passkey.ceremony.rejected", ceremony, reason });
		});
	}

	public registrationOptions(account: PasskeyAccountRef, exclude: readonly PasskeyCredentialRef[]): Promise<PasskeyRegistrationOptions> {
		return this.relyingParty.registrationOptions(account, exclude);
	}

	public verifyRegistration(response: PasskeyRegistrationResponse, isExpectedChallenge: ChallengeCheck): Promise<CeremonyVerification<VerifiedPasskeyCredential>> {
		return this.relyingParty.verifyRegistration(response, isExpectedChallenge);
	}

	public authenticationOptions(allow: readonly PasskeyCredentialRef[]): Promise<PasskeyAuthenticationOptions> {
		return this.relyingParty.authenticationOptions(allow);
	}

	public verifyAuthentication(
		response: PasskeyAuthenticationResponse,
		key: StoredPasskeyKey,
		isExpectedChallenge: ChallengeCheck,
	): Promise<CeremonyVerification<PasskeyAssertion>> {
		return this.relyingParty.verifyAuthentication(response, key, isExpectedChallenge);
	}

	public userHandleOf(userId: string): string {
		return this.relyingParty.userHandleOf(userId);
	}

	public appAssociations(): PasskeyAppAssociations {
		return this.relyingParty.appAssociations();
	}
}
