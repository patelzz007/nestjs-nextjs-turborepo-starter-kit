import { Command } from "@nestjs/cqrs";

import type { ActorContext } from "../../../../../platform/application/actor-context";

export interface PurgeStaleMagicLinksInput {
	readonly reason: string;
}

/** Cron: soft-delete used and expired magic links past their retention. Returns how many. */
export class PurgeStaleMagicLinksCommand extends Command<number> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: PurgeStaleMagicLinksInput,
	) {
		super();
	}
}
