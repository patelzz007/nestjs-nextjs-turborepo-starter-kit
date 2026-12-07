import { Inject, Injectable } from "@nestjs/common";
import type { EpochMs, LoginTwoFactorPendingResponse, SignInFirstFactor } from "@workspace/shared";

import type { ActorContext } from "../../../../platform/application/actor-context";
import type { UnitOfWork } from "../../../../platform/application/unit-of-work.port";
import { TwoFactorLoginChallenge } from "../../domain/aggregates/two-factor-login-challenge.aggregate";
import type { UserAccount } from "../../domain/aggregates/user-account.aggregate";
import type { SessionDeviceContext } from "../../domain/value-objects/session-device.value-object";
import type { IdentityScope } from "../identity-scope";
import type { IdGeneratorPort } from "../ports/id-generator.port";
import type { IdentityTokensPort } from "../ports/identity-tokens.port";
import { ID_GENERATOR, IDENTITY_TOKENS, IDENTITY_UNIT_OF_WORK, LOGIN_CHALLENGE_OPERATION } from "../ports/identity.tokens";

/** The sign-in a second factor is asked for. */
export interface SecondFactorRequest {
	readonly clientType: string | null;
	readonly device: SessionDeviceContext;
	/** What proved the first factor: the session's sign-in method names it after the second. */
	readonly firstFactor: SignInFirstFactor;
}

/**
 * The step after a first factor of an account with two-factor authentication: open a LOGIN challenge and answer
 * its signed reference (`tempToken`). The reference carries the first factor so the completed session records
 * "magic link + authenticator" as truthfully as "password + authenticator". The second step may use a passkey
 * instead of a code when the account has one (ADR 080).
 */
@Injectable()
export class SecondFactorChallenge {
	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(IDENTITY_TOKENS) private readonly tokens: IdentityTokensPort,
		@Inject(ID_GENERATOR) private readonly ids: IdGeneratorPort,
	) {}

	public async open(actor: ActorContext, account: UserAccount, request: SecondFactorRequest, now: EpochMs): Promise<LoginTwoFactorPendingResponse> {
		const challenge: TwoFactorLoginChallenge = TwoFactorLoginChallenge.open(
			{
				id: this.ids.next(),
				userId: account.id,
				purpose: "LOGIN",
				clientType: request.clientType,
				deviceInfo: request.device.userAgent,
				ipAddress: request.device.ipAddress,
			},
			now,
		);
		const passkeyCount: number = await this.uow.runSystemOperation(LOGIN_CHALLENGE_OPERATION, actor, async (scope: IdentityScope): Promise<number> => {
			await scope.challenges.add(challenge);
			return scope.passkeys.countLive(account.id);
		});
		const state = challenge.snapshot;
		const tempToken: string = await this.tokens.signChallengeRef({
			sub: state.userId,
			challengeId: state.id,
			purpose: state.purpose,
			firstFactor: request.firstFactor,
			clientType: state.clientType,
			deviceInfo: state.deviceInfo,
			ipAddress: state.ipAddress,
		});
		return { requiresTwoFactor: true, tempToken, message: "Two-factor authentication required", passkeyAvailable: passkeyCount > 0 };
	}
}
