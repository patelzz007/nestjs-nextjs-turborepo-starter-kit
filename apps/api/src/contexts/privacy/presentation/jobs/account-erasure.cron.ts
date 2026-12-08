import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";

import { systemActor } from "../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import { SystemCommandDispatcher } from "../../../../platform/application/system-command-dispatcher";
import { CompleteDueErasuresCommand } from "../../application/commands/complete-due-erasures/complete-due-erasures.command";
import { ACCOUNT_ERASURE_SERVICE } from "../../application/ports/account-erasure.store";
import type { AccountErasureService } from "../../application/services/account-erasure.service";

/**
 * Every hour: carry out account erasures whose 30-day grace period has ended (ADR 077).
 *
 * What: runs `AccountErasureService.completeDue` as the audited system command {@link CompleteDueErasuresCommand},
 * and logs the run when it did anything.
 * Where to use: registered by `PrivacyModule`; Nest's scheduler calls `run`.
 * Principles: single responsibility (scheduling and logging only — the erasure rules are the service's); dependency
 * inversion (the dispatcher and the service are injected, so the spec passes fakes).
 */
@Injectable()
export class AccountErasureCron {
	private readonly logger: Logger = new Logger(AccountErasureCron.name);

	/**
	 * @param dispatcher - Audits the run and gives it one correlation id.
	 * @param erasures - Carries out the due erasures.
	 */
	public constructor(
		@Inject(SystemCommandDispatcher) private readonly dispatcher: Pick<SystemCommandDispatcher, "run">,
		@Inject(ACCOUNT_ERASURE_SERVICE) private readonly erasures: Pick<AccountErasureService, "completeDue">,
	) {}

	/** One hourly run; waits for the previous one to finish (`waitForCompletion`). */
	@Cron(CronExpression.EVERY_HOUR, { waitForCompletion: true })
	public async run(): Promise<void> {
		const actor = systemActor(ACCOUNT_ERASE_OPERATION, "cron", null, "Carry out account erasures past their grace period", null);
		const run = await this.dispatcher.run(new CompleteDueErasuresCommand(actor), { kind: "cron", name: "account-erasure" }, () => this.erasures.completeDue(actor));
		if (run.completed + run.failed + run.blocked > 0) {
			this.logger.log({ event: "privacy.erasure.run", ...run });
		}
	}
}
