import { Inject, Injectable } from "@nestjs/common";
import { epochMs, type LinkedSocialIdentity, type LinkedSocialIdentityList, type SocialProvidersResponse } from "@workspace/shared";

import type { SocialIdentity } from "@kit/social-sign-in";
import type { ActorContext } from "../../../../platform/application/actor-context";
import type { UnitOfWork } from "../../../../platform/application/unit-of-work.port";
import type { IdentityScope } from "../identity-scope";
import { IDENTITY_UNIT_OF_WORK, SOCIAL_SIGN_IN } from "../ports/identity.tokens";
import type { SocialSignInPort } from "../ports/social-sign-in.port";

/** A linked identity as the account page shows it (the provider's id for the person stays on the server). */
export function linkedSocialIdentityOf(identity: SocialIdentity): LinkedSocialIdentity {
	const { id, provider, email, displayName, linkedAt, lastSignInAt } = identity.snapshot;
	return { id, provider, email, displayName, linkedAt: epochMs(linkedAt), lastSignInAt: lastSignInAt === null ? null : epochMs(lastSignInAt) };
}

/** Social sign-in reads (ADR 096: single-port reads are application services): the providers on offer, the account's links. */
@Injectable()
export class SocialIdentitiesApplicationService {
	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(SOCIAL_SIGN_IN) private readonly social: SocialSignInPort,
	) {}

	/** The providers sign-in pages draw buttons for. */
	public providers(): SocialProvidersResponse {
		return { providers: [...this.social.configuredProviders()] };
	}

	/** The caller's linked provider accounts, oldest link first (read under the caller's own row-level security). */
	public async list(actor: ActorContext, userId: string): Promise<LinkedSocialIdentityList> {
		const identities: readonly SocialIdentity[] = await this.uow.run(actor, (scope: IdentityScope) => scope.socialIdentities.listOf(userId));
		return { identities: identities.map(linkedSocialIdentityOf) };
	}
}
