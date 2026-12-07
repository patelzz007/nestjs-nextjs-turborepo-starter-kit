import { Inject, Injectable } from "@nestjs/common";
import type { EpochMs } from "@workspace/shared";

import { tokenDigest } from "@kit/encryption";
import type { SocialProfile, SocialSignInAttempt, SocialSignInAttemptState, SocialSignInPurpose } from "@kit/social-sign-in";
import type { ActorContext } from "../../../../platform/application/actor-context";
import type { UnitOfWork } from "../../../../platform/application/unit-of-work.port";
import { SocialSignInInvalidError } from "../../domain/errors/identity.errors";
import type { SocialReturnProof } from "../commands/complete-social-sign-in/complete-social-sign-in.command";
import type { IdentityScope } from "../identity-scope";
import { IDENTITY_UNIT_OF_WORK, SOCIAL_COMPLETE_OPERATION, SOCIAL_SIGN_IN } from "../ports/identity.tokens";
import type { SocialSignInPort } from "../ports/social-sign-in.port";

/** A consumed attempt and the verified person the provider says signed in. */
export interface ConsumedSocialAttempt {
	readonly attempt: SocialSignInAttemptState;
	readonly profile: SocialProfile;
}

/**
 * The first half of completing a social sign-in or link, shared by both: consume the attempt (compare-and-set on
 * `usedAt IS NULL`, only with the starting page's binding, only for the expected purpose and account) in its own short
 * transaction, then exchange the code with the provider OUTSIDE any transaction (a slow provider never holds a
 * connection). Every refusal — unknown, used, expired, unbound, wrong purpose, refused code, token that does not
 * verify — is the same {@link SocialSignInInvalidError}.
 */
@Injectable()
export class SocialAttemptConsumption {
	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(SOCIAL_SIGN_IN) private readonly social: SocialSignInPort,
	) {}

	/** The consumed attempt and the provider's verified profile; `userId` is the linking account (`null` to sign in). */
	public async consume(actor: ActorContext, proof: SocialReturnProof, purpose: SocialSignInPurpose, userId: string | null, now: EpochMs): Promise<ConsumedSocialAttempt> {
		const attempt: SocialSignInAttemptState | null = await this.uow.runSystemOperation(
			SOCIAL_COMPLETE_OPERATION,
			actor,
			async (scope: IdentityScope): Promise<SocialSignInAttemptState | null> => {
				const found: SocialSignInAttempt | null = await scope.socialAttempts.findByStateDigest(tokenDigest(proof.state));
				if (found === null || found.snapshot.purpose !== purpose || found.snapshot.userId !== userId) {
					return null;
				}
				return found.tryConsume(proof.binding, now) && (await scope.socialAttempts.saveConsumed(found)) ? found.snapshot : null;
			},
		);
		if (attempt === null) {
			throw new SocialSignInInvalidError();
		}
		const profile: SocialProfile | null = await this.social.profile(attempt.provider, { code: proof.code, codeVerifier: attempt.codeVerifier, nonce: attempt.nonce });
		if (profile === null) {
			throw new SocialSignInInvalidError();
		}
		return { attempt, profile };
	}
}
