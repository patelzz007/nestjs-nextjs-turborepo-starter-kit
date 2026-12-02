// ============================================
// infrastructure/operations.scheduler.ts — the console's timers, on every instance
// ============================================
// Every 10 s: this instance's heartbeat. Every minute: the collection (dependencies, alert rules)
// on whichever instance wins the minute's lock. Every hour: the history rollup and retention, and
// the backup schedule and the weekly restore drill. Each tick never rejects: a failure is logged and the next tick retries.

import { Inject, Injectable, Logger, type BeforeApplicationShutdown, type OnApplicationShutdown, type OnModuleInit } from "@nestjs/common";
import { SchedulerRegistry } from "@nestjs/schedule";
import { OPS_HOUR_MS, OPS_MINUTE_MS, OPS_SAMPLE_INTERVAL_MS, CaughtValueSchema } from "@workspace/shared";

import type { BackupRunner } from "../application/services/backup-runner";
import type { RestoreDrillService } from "../application/services/restore-drill.service";
import { RESTORE_DRILL_SERVICE } from "../application/ports/restore-drill.port";
import { systemActor } from "../../../platform/application/actor-context";
import type { HistoryMaintainer } from "../application/services/history-maintainer";
import type { InstanceReporter } from "../application/services/instance-reporter";
import type { OperationsMonitor } from "../application/services/operations-monitor";
import { BACKUP_RUNNER, HISTORY_MAINTAINER, INSTANCE_REPORTER, OPERATIONS_MONITOR, OPS_RESTORE_DRILL_OPERATION } from "../application/ports/operations.tokens";
import { caughtErrorLogFields } from "../../../platform/application/errors/caught-error-log";
import { InFlightWork } from "../../../platform/application/in-flight-work";

const HEARTBEAT_INTERVAL_ID = "operations.heartbeat";
const MINUTE_INTERVAL_ID = "operations.minute";
const HOUR_INTERVAL_ID = "operations.hour";
/** The hourly work also runs this long after boot, so a fresh deployment does not wait an hour. */
const FIRST_HOURLY_RUN_DELAY_MS = OPS_MINUTE_MS;

@Injectable()
export class OperationsScheduler implements OnModuleInit, BeforeApplicationShutdown, OnApplicationShutdown {
	private readonly logger: Logger = new Logger(OperationsScheduler.name);
	private readonly ticks = new InFlightWork();
	private firstHourly: NodeJS.Timeout | undefined;

	public constructor(
		@Inject(SchedulerRegistry) private readonly registry: Pick<SchedulerRegistry, "addInterval" | "doesExist" | "deleteInterval">,
		@Inject(INSTANCE_REPORTER) private readonly reporter: Pick<InstanceReporter, "tick" | "leave">,
		@Inject(OPERATIONS_MONITOR) private readonly monitor: Pick<OperationsMonitor, "collectMinute">,
		@Inject(HISTORY_MAINTAINER) private readonly maintainer: Pick<HistoryMaintainer, "maintain">,
		@Inject(BACKUP_RUNNER) private readonly backups: Pick<BackupRunner, "scheduledCheck">,
		@Inject(RESTORE_DRILL_SERVICE) private readonly drills: Pick<RestoreDrillService, "scheduleIfDue">,
	) {}

	public onModuleInit(): void {
		this.every(HEARTBEAT_INTERVAL_ID, OPS_SAMPLE_INTERVAL_MS, () => this.reporter.tick());
		this.every(MINUTE_INTERVAL_ID, OPS_MINUTE_MS, async () => {
			await this.monitor.collectMinute();
		});
		this.every(HOUR_INTERVAL_ID, OPS_HOUR_MS, () => this.hourly());
		this.firstHourly = setTimeout((): void => {
			void this.ticks.track(() => this.safely("operations.hourly", () => this.hourly()));
		}, FIRST_HOURLY_RUN_DELAY_MS);
		this.firstHourly.unref();
	}

	/** Shutdown, first half: the timers stop, and a tick in progress finishes while its connections are open (ADR 095). */
	public async beforeApplicationShutdown(): Promise<void> {
		clearTimeout(this.firstHourly);
		for (const id of [HEARTBEAT_INTERVAL_ID, MINUTE_INTERVAL_ID, HOUR_INTERVAL_ID]) {
			if (this.registry.doesExist("interval", id)) {
				this.registry.deleteInterval(id);
			}
		}
		await this.ticks.settled();
	}

	/** Shutdown, second half: this instance leaves the list (so it is not reported Down), before the shared Redis clients close. */
	public async onApplicationShutdown(): Promise<void> {
		await this.safely("operations.leave", () => this.reporter.leave());
	}

	private async hourly(): Promise<void> {
		await this.maintainer.maintain();
		await this.backups.scheduledCheck();
		// Enhancement 2.6: a weekly restore drill, queued once per week however many instances ask.
		await this.drills.scheduleIfDue(systemActor(OPS_RESTORE_DRILL_OPERATION, "cron", null, "Queue the weekly restore drill when it is due", null));
	}

	private every(id: string, intervalMs: number, work: () => Promise<void>): void {
		const timer: NodeJS.Timeout = setInterval((): void => {
			void this.ticks.track(() => this.safely(id, work));
		}, intervalMs);
		timer.unref();
		this.registry.addInterval(id, timer);
	}

	private async safely(id: string, work: () => Promise<void>): Promise<void> {
		try {
			await work();
		} catch (error) {
			this.logger.error({ event: `${id}.failed`, ...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data) });
		}
	}
}
