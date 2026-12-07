import { Inject, Logger } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";

import { CLOCK, type Clock } from "@kit/core";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import { EXPIRED_RESET_TOKEN_GRACE_MS, USED_RESET_TOKEN_RETENTION_MS } from "../../../domain/entities/password-reset-token.entity";
import type { IdentityScope } from "../../identity-scope";
import { IDENTITY_UNIT_OF_WORK, MAGIC_LINK_CLEANUP_OPERATION } from "../../ports/identity.tokens";
import { PurgeStaleMagicLinksCommand } from "./purge-stale-magic-links.command";

/**
 * Cron: soft-deletes (never DELETEs) magic links used more than seven days ago and links an hour past expiry — the same
 * retention as password reset links (both are one-time email credentials), in one set-based write.
 */
@CommandHandler(PurgeStaleMagicLinksCommand)
export class PurgeStaleMagicLinksHandler implements ICommandHandler<PurgeStaleMagicLinksCommand, number> {
	private readonly logger: Logger = new Logger(PurgeStaleMagicLinksHandler.name);

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	public async execute(command: PurgeStaleMagicLinksCommand): Promise<number> {
		const retired: number = await this.uow.runSystemOperation(MAGIC_LINK_CLEANUP_OPERATION, command.actor, (scope) =>
			scope.magicLinks.retireStale(this.clock.now(), USED_RESET_TOKEN_RETENTION_MS, EXPIRED_RESET_TOKEN_GRACE_MS),
		);
		if (retired > 0) {
			this.logger.log({ event: "auth.magic_links.retired", retired });
		}
		return retired;
	}
}
