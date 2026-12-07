import { Inject, Logger } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";

import { CLOCK, type Clock } from "@kit/core";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import type { IdentityScope } from "../../identity-scope";
import { IDENTITY_UNIT_OF_WORK, SOCIAL_CLEANUP_OPERATION } from "../../ports/identity.tokens";
import { PurgeStaleSocialSignInAttemptsCommand } from "./purge-stale-social-sign-in-attempts.command";

/** A day: long enough to investigate a failed sign-in from the logs, short for a table that holds PKCE verifiers. */
export const SOCIAL_ATTEMPT_RETENTION_MS = 86_400_000;

/** Cron: soft-deletes (never DELETEs) social sign-in attempts a day after use or expiry, in one set-based write. */
@CommandHandler(PurgeStaleSocialSignInAttemptsCommand)
export class PurgeStaleSocialSignInAttemptsHandler implements ICommandHandler<PurgeStaleSocialSignInAttemptsCommand, number> {
	private readonly logger: Logger = new Logger(PurgeStaleSocialSignInAttemptsHandler.name);

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	public async execute(command: PurgeStaleSocialSignInAttemptsCommand): Promise<number> {
		const retired: number = await this.uow.runSystemOperation(SOCIAL_CLEANUP_OPERATION, command.actor, (scope: IdentityScope) =>
			scope.socialAttempts.retireStale(this.clock.now(), SOCIAL_ATTEMPT_RETENTION_MS),
		);
		if (retired > 0) {
			this.logger.log({ event: "auth.social_attempts.retired", retired });
		}
		return retired;
	}
}
