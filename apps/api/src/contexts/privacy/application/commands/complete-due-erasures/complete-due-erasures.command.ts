import type { SystemActorContext } from "../../../../../platform/application/actor-context";
import type { SystemCommand } from "../../../../../platform/application/system-command-dispatcher";

/**
 * "Carry out account erasures whose 30-day grace period has ended" (ADR 077), as the hourly cron records it.
 *
 * What: a value object naming the run for the system-command audit row (its class name and its actor's operation).
 * Why it stays: the cron goes through `SystemCommandDispatcher.run`, which audits every non-request entry point;
 * the work itself is `AccountErasureService.completeDue`, called directly (no handler, no command bus — architecture
 * simplification, step 6).
 * Where to use: `AccountErasureCron` only.
 * Principle: value object (immutable data, no behaviour).
 */
export class CompleteDueErasuresCommand implements SystemCommand {
	/**
	 * @param actor - The cron's system actor (`privacy.account.erase`).
	 */
	public constructor(public readonly actor: SystemActorContext) {}
}
