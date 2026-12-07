import { Inject, Injectable } from "@nestjs/common";
import type { SocialProviderAnswer } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import { tokenDigest } from "@kit/encryption";
import { SocialProviderReturnSchema, type SocialSignInAttempt } from "@kit/social-sign-in";
import type { ActorContext } from "../../../../platform/application/actor-context";
import type { UnitOfWork } from "../../../../platform/application/unit-of-work.port";
import type { IdentityScope } from "../identity-scope";
import { IDENTITY_UNIT_OF_WORK, SOCIAL_RETURN_OPERATION, SOCIAL_RETURN_URLS } from "../ports/identity.tokens";
import type { SocialReturnUrls } from "./social-return-urls";

/** The error a callback page shows when the provider's answer matches no open sign-in (old tab, replay, forged state). */
export const SOCIAL_RETURN_EXPIRED = "expired";

/** OAuth's error for a person who said no (also used when a provider sends neither a code nor an error). */
export const SOCIAL_RETURN_DENIED = "access_denied";

/**
 * The provider's redirect (the one URI registered at every provider): finds the started sign-in by its `state` and
 * sends the person back to the app that started it — its callback page or the phone's deep link — with the `state`
 * and the code (or the provider's error). Nothing is consumed here: completing needs the binding only that app holds.
 * An answer matching no open attempt goes to the web app's callback page with `error=expired`.
 */
@Injectable()
export class SocialReturnApplicationService {
	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(SOCIAL_RETURN_URLS) private readonly returnUrls: SocialReturnUrls,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	/** Where to redirect the browser to. */
	public async destination(actor: ActorContext, answer: SocialProviderAnswer): Promise<string> {
		const parsed = SocialProviderReturnSchema.safeParse(answer);
		if (!parsed.success) {
			return withParameters(this.returnUrls.fallback, { error: SOCIAL_RETURN_EXPIRED });
		}
		const { state, code, error } = parsed.data;
		const attempt: SocialSignInAttempt | null = await this.uow.runSystemOperation(SOCIAL_RETURN_OPERATION, actor, (scope: IdentityScope) =>
			scope.socialAttempts.findByStateDigest(tokenDigest(state)),
		);
		if (attempt === null || !attempt.isUsableAt(this.clock.now())) {
			return withParameters(this.returnUrls.fallback, { error: SOCIAL_RETURN_EXPIRED });
		}
		const outcome = code === undefined ? { error: error ?? SOCIAL_RETURN_DENIED } : { code };
		return withParameters(attempt.snapshot.returnUrl, { state, ...outcome });
	}
}

/** `base` with `parameters` as its query string (app schemes included: `starter://auth/social/callback?…`). */
function withParameters(base: string, parameters: Readonly<Record<string, string>>): string {
	const url = new URL(base);
	for (const [name, value] of Object.entries(parameters)) {
		url.searchParams.set(name, value);
	}
	return url.toString();
}
