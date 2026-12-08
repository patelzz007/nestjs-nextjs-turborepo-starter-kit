import type { SystemActorContext } from "../../../../../platform/application/actor-context";
import type { SystemCommand } from "../../../../../platform/application/system-command-dispatcher";

/**
 * "Remove audit records past the ten-year retention (or, `dryRun`, only count them)" (ADR 078), as the weekly cron
 * records it in the system-command audit.
 *
 * What: a value object; the work is `AuditRetentionService.purgeExpired`, called directly (no handler, no bus).
 * Where to use: `AuditRecordRetentionCron`.
 * Principle: value object (immutable data, no behaviour).
 */
export class PurgeExpiredAuditRecordsCommand implements SystemCommand {
	/**
	 * @param actor - The cron's system actor.
	 * @param dryRun - Only count what would be removed.
	 */
	public constructor(
		public readonly actor: SystemActorContext,
		public readonly dryRun: boolean,
	) {}
}
