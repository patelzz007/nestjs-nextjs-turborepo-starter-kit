import { Command } from "@nestjs/cqrs";

import type { ActorContext } from "../../../../../platform/application/actor-context";

export interface PurgeStaleSocialSignInAttemptsInput {
	readonly reason: string;
}

/** Cron: soft-delete social sign-in attempts a day after use or expiry. Returns how many. */
export class PurgeStaleSocialSignInAttemptsCommand extends Command<number> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: PurgeStaleSocialSignInAttemptsInput,
	) {
		super();
	}
}
