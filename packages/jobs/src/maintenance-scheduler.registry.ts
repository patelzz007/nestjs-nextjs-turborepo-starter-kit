// ============================================
// maintenance-scheduler.registry.ts — every periodic maintenance job of a service, registered together after boot
// ============================================
// Modules `add` their schedulers while they initialise (nothing touches Redis then, so boot never waits on it); after
// bootstrap every registration runs at once (`Promise.allSettled`), bounded by `MAINTENANCE_SCHEDULER_TIMEOUT_MS`. As a
// CRITICAL health indicator it keeps readiness at 503 until that first attempt settles. A failure or timeout does not
// hold the instance out of rotation: it is reported (`retrying`, with the failed scheduler ids) and retried every
// `MAINTENANCE_SCHEDULER_RETRY_MS` — a Redis blip at boot must not become an outage, and `upsertJobScheduler` is
// idempotent, so retrying an already-registered scheduler is harmless. Shutdown stops the retries and waits for an
// attempt in progress, before the queues close.
//
// Design: Registry (collects registrations from many modules — Open/Closed: a module adds, the registry never names
// it); State (`pending` → `registered` / `retrying`); DIP — the product's job preset comes in through a token; it also
// implements `@kit/health`'s `ModuleHealthIndicator` port (Liskov: usable wherever an indicator is).

import { Inject, Injectable, Logger, type BeforeApplicationShutdown, type OnApplicationBootstrap } from "@nestjs/common";
import type { JobsOptions } from "bullmq";

import { InFlightWork } from "@kit/core";
import type { ModuleHealthIndicator, ModuleHealthReport } from "@kit/health";

import { registerMaintenanceScheduler, type MaintenanceSchedulerDefinition, type MaintenanceSchedulerQueue } from "./maintenance-scheduler";

/** How long the first registration of every scheduler may take before readiness stops waiting for it. */
export const MAINTENANCE_SCHEDULER_TIMEOUT_MS = 10_000;
/** The pause before a failed or timed-out registration is tried again. */
export const MAINTENANCE_SCHEDULER_RETRY_MS = 30_000;

/** Injection token: the product's BullMQ job options for every maintenance tick (its `removeOnComplete` / `removeOnFail` bound Redis). */
export const MAINTENANCE_JOB_OPTIONS = "MAINTENANCE_JOB_OPTIONS";

/** Where the registrations stand: still on the first attempt, all registered, or retrying after a failure. */
export type MaintenanceSchedulerState = "pending" | "registered" | "retrying";

/** One periodic maintenance job a module asked for. */
interface SchedulerRegistration {
	/** The queue the scheduler belongs to. */
	readonly queue: MaintenanceSchedulerQueue;
	/** The scheduler. */
	readonly definition: MaintenanceSchedulerDefinition<object>;
}

/**
 * Registers every periodic maintenance job of the service, together, once it has booted.
 *
 * **How to use:** inject it in a queue module and call `registry.add(queue, definition)` from `onModuleInit`; register
 * it as a CRITICAL health indicator so readiness waits for the first attempt.
 * **Where to use:** every module that owns a periodic BullMQ job (outbox drains, retention sweeps, expiries).
 * **Design:** Registry + State; health-indicator port (see the file header).
 */
@Injectable()
export class MaintenanceSchedulerRegistry implements OnApplicationBootstrap, BeforeApplicationShutdown, ModuleHealthIndicator {
	private readonly _logger: Logger = new Logger(MaintenanceSchedulerRegistry.name);

	private readonly _attempts: InFlightWork = new InFlightWork();

	private readonly _registrations: SchedulerRegistration[] = [];

	private readonly _jobOptions: JobsOptions;

	private _state: MaintenanceSchedulerState = "pending";

	private _failedSchedulerIds: readonly string[] = [];

	private _retryTimer: NodeJS.Timeout | undefined;

	private _stopped = false;

	/**
	 * Binds the product's maintenance job options.
	 *
	 * **How to use:** Nest injects `MAINTENANCE_JOB_OPTIONS`; tests pass the options directly.
	 * **Where to use:** `MaintenanceSchedulerModule.forRoot` and tests.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(@Inject(MAINTENANCE_JOB_OPTIONS) jobOptions: JobsOptions) {
		this._jobOptions = jobOptions;
	}

	/**
	 * Queues a scheduler for registration. It never waits on Redis.
	 *
	 * **How to use:** `registry.add(queue, { queueName, schedulerId, everyMs, jobName, data })`.
	 * **Where to use:** a queue module's `onModuleInit`.
	 * **Design:** Registry add (Open/Closed).
	 */
	public add<TData extends object>(queue: MaintenanceSchedulerQueue, definition: MaintenanceSchedulerDefinition<TData>): void {
		this._registrations.push({ queue, definition });
	}

	/**
	 * Starts the first registration attempt (not awaited: boot does not wait on Redis).
	 *
	 * **How to use:** Nest calls it.
	 * **Where to use:** the Nest lifecycle only.
	 * **Design:** Lifecycle hook.
	 */
	public onApplicationBootstrap(): void {
		void this._attempts.track(() => this.registerAll());
	}

	/**
	 * Stops the retries and waits for an attempt in progress.
	 *
	 * **How to use:** Nest calls it (before the queues close).
	 * **Where to use:** the Nest lifecycle only.
	 * **Design:** Lifecycle hook; graceful shutdown.
	 */
	public async beforeApplicationShutdown(): Promise<void> {
		this._stopped = true;
		clearTimeout(this._retryTimer);
		await this._attempts.settled();
	}

	/**
	 * Where the registrations stand.
	 *
	 * **How to use:** `registry.currentState`.
	 * **Where to use:** diagnostics and tests.
	 * **Design:** Query.
	 */
	public get currentState(): MaintenanceSchedulerState {
		return this._state;
	}

	/**
	 * Registers every queued scheduler at once; resolves when the attempt settled (or timed out), scheduling a retry
	 * for any that failed.
	 *
	 * **How to use:** called by the bootstrap hook and the retry timer; tests call it directly.
	 * **Where to use:** inside the registry.
	 * **Design:** Command with a bounded wait.
	 */
	public async registerAll(): Promise<void> {
		const outcomes = await this.withTimeout(
			Promise.allSettled(
				this._registrations.map(({ queue, definition }: SchedulerRegistration): Promise<void> =>
					registerMaintenanceScheduler(queue, definition, this._logger, this._jobOptions),
				),
			),
		);
		const failed: string[] =
			outcomes === null
				? this._registrations.map(({ definition }: SchedulerRegistration): string => definition.schedulerId)
				: this._registrations.flatMap(({ definition }: SchedulerRegistration, index: number): string[] =>
						outcomes.at(index)?.status === "fulfilled" ? [] : [definition.schedulerId],
					);
		this._failedSchedulerIds = failed;
		if (failed.length === 0) {
			this._state = "registered";
			this._logger.log(`Registered ${String(this._registrations.length)} BullMQ maintenance scheduler(s)`);
			return;
		}
		this._state = "retrying";
		this._logger.warn(
			`Could not register maintenance scheduler(s) ${failed.join(", ")}${outcomes === null ? ` within ${String(MAINTENANCE_SCHEDULER_TIMEOUT_MS)} ms` : ""}; retrying in ${String(MAINTENANCE_SCHEDULER_RETRY_MS)} ms`,
		);
		this.scheduleRetry();
	}

	/**
	 * Ready once the first attempt settled; a later failure is reported, not fatal.
	 *
	 * **How to use:** registered as a CRITICAL indicator with `@kit/health`.
	 * **Where to use:** readiness.
	 * **Design:** Health-indicator port.
	 */
	public isHealthy(): Promise<boolean> {
		return Promise.resolve(this._state !== "pending");
	}

	/**
	 * The state, how many schedulers were added, and which failed.
	 *
	 * **How to use:** shown by the health diagnostics.
	 * **Where to use:** `@kit/health`.
	 * **Design:** Health-indicator port.
	 */
	public getReport(): Promise<ModuleHealthReport> {
		return Promise.resolve({ state: this._state, schedulers: this._registrations.length, failed: this._failedSchedulerIds.join(",") });
	}

	/**
	 * Tries again later, unless shutdown began.
	 *
	 * **Design:** Unref'd timer (never keeps the process alive).
	 */
	private scheduleRetry(): void {
		if (this._stopped) {
			return;
		}
		this._retryTimer = setTimeout((): void => {
			void this._attempts.track(() => this.registerAll());
		}, MAINTENANCE_SCHEDULER_RETRY_MS);
		this._retryTimer.unref();
	}

	/**
	 * The settled outcomes, or `null` when they took longer than the timeout.
	 *
	 * **Design:** Deadline decorator around a promise.
	 */
	private async withTimeout<T>(work: Promise<T>): Promise<T | null> {
		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<null>((resolve): void => {
			timer = setTimeout((): void => {
				resolve(null);
			}, MAINTENANCE_SCHEDULER_TIMEOUT_MS);
		});
		try {
			return await Promise.race([work, timeout]);
		} finally {
			clearTimeout(timer);
		}
	}
}
