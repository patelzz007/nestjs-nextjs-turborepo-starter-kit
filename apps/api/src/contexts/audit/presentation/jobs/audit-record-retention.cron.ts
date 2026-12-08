import { Inject, Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";

import { systemActor } from "../../../../platform/application/actor-context";
import { SystemCommandDispatcher } from "../../../../platform/application/system-command-dispatcher";
import { PurgeExpiredAuditRecordsCommand } from "../../application/commands/purge-expired-audit-records/purge-expired-audit-records.command";
import { AUDIT_RECORD_RETENTION_OPERATION } from "../../application/ports/audit-retention.port";
import { AuditRetentionService } from "../../application/services/audit-retention.service";

/**
 * Weekly: remove audit records past the ten-year retention, skipping legal holds (ADR 078).
 *
 * What: runs `AuditRetentionService.purgeExpired` for real (never a dry run) as the audited system command
 * {@link PurgeExpiredAuditRecordsCommand}, and logs one line per table.
 * Where to use: registered by `AuditModule`; Nest's scheduler calls `purge`.
 * Principles: single responsibility (scheduling and logging; the retention rules are the service's); dependency
 * inversion (dispatcher and service injected, faked in the spec).
 */
@Injectable()
export class AuditRecordRetentionCron {
	private readonly logger: Logger = new Logger(AuditRecordRetentionCron.name);

	/**
	 * @param dispatcher - Audits the run and gives it one correlation id.
	 * @param retention - The retention algorithm.
	 */
	public constructor(
		@Inject(SystemCommandDispatcher) private readonly dispatcher: Pick<SystemCommandDispatcher, "run">,
		@Inject(AuditRetentionService) private readonly retention: Pick<AuditRetentionService, "purgeExpired">,
	) {}

	/** One weekly run; waits for the previous one to finish. */
	@Cron(CronExpression.EVERY_WEEK, { waitForCompletion: true })
	public async purge(): Promise<void> {
		const actor = systemActor(AUDIT_RECORD_RETENTION_OPERATION, "cron", null, "Remove audit records past the ten-year retention", null);
		const runs = await this.dispatcher.run(new PurgeExpiredAuditRecordsCommand(actor, false), { kind: "cron", name: "audit-record-retention" }, () =>
			this.retention.purgeExpired(actor, false),
		);
		for (const run of runs) {
			this.logger.log({ event: "audit.retention.run", ...run });
		}
	}
}
