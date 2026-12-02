// ============================================
// infrastructure/load-test/load-test-queue.ts — the load runner's queue, and its events
// ============================================
// The API never runs a load test itself: it adds a job to `operations.load-test`, which the separate
// load runner (apps/load-runner) takes. The runner reports back through BullMQ's own events —
// `active`, `progress` (each second) and `completed` / `failed` — which `LoadTestEventsListener`
// turns into `LoadTestRecorder` calls on every API instance (the recorder is idempotent).

import { randomBytes } from "node:crypto";

import { OnQueueEvent, QueueEventsHost, QueueEventsListener } from "@nestjs/bullmq";
import { Inject, Logger } from "@nestjs/common";
import { LoadTestOutcomeSchema, LoadTestProgressSchema, QUEUE_JOB_OPTIONS, QUEUE_NAMES, type JsonValue, type LoadTestJob, CaughtValueSchema } from "@workspace/shared";
import * as bcrypt from "bcrypt";
import type { JobProgress, Queue } from "bullmq";

import type { LoadTestPasswordPort, LoadTestQueuePort } from "../../application/ports/load-test.ports";
import { LOAD_TEST_RECORDER } from "../../application/ports/operations.tokens";
import type { LoadTestRecorder } from "../../application/services/load-test-recorder";
import { caughtErrorLogFields } from "../../../../platform/application/errors/caught-error-log";

/** The job name on the `operations.load-test` queue. */
export const LOAD_TEST_JOB_NAME = "run-load-test";

export class BullLoadTestQueue implements LoadTestQueuePort {
	public readonly available = true;

	public constructor(private readonly queue: Pick<Queue<LoadTestJob>, "add" | "getJob">) {}

	/** `jobId` = run id: one job per run. Never retried (`operationsLoadTest`: one attempt). */
	public async enqueue(job: LoadTestJob): Promise<void> {
		await this.queue.add(LOAD_TEST_JOB_NAME, job, { ...QUEUE_JOB_OPTIONS.operationsLoadTest, jobId: job.runId });
	}

	public async removeWaiting(runId: string): Promise<boolean> {
		const job = await this.queue.getJob(runId);
		if (job === undefined || !(await job.isWaiting())) {
			return false;
		}
		await job.remove();
		return true;
	}
}

/** Without Redis there is no runner to hand a run to. */
export class UnavailableLoadTestQueue implements LoadTestQueuePort {
	public readonly available = false;

	public enqueue(): Promise<void> {
		return Promise.reject(new Error("Load tests need Redis (REDIS_URL) for the load runner's queue"));
	}

	public removeWaiting(): Promise<boolean> {
		return Promise.resolve(false);
	}
}

/** A fresh random password per run (never stored in clear), and its bcrypt hash for every load-test user. */
export class RandomLoadTestPasswords implements LoadTestPasswordPort {
	public constructor(private readonly saltRounds: number) {}

	public async issue(): Promise<{ readonly password: string; readonly hash: string }> {
		const passwordBytes = 24;
		const password = `Lt1!${randomBytes(passwordBytes).toString("base64url")}`;
		return { password, hash: await bcrypt.hash(password, this.saltRounds) };
	}
}

/** What the listener records: the load runner's lifecycle of one run. */
export type LoadTestEventsRecorder = Pick<LoadTestRecorder, "started" | "progress" | "finished" | "failed">;

/**
 * Listens to the runner's events and records them (ADAPTER from BullMQ events to the recorder). The queue's
 * `QueueEvents` connection is opened and closed by `@nestjs/bullmq` with the queue's own options (Redis and the
 * shared `BULLMQ_PREFIX`), like every worker's.
 */
@QueueEventsListener(QUEUE_NAMES.operationsLoadTest)
export class LoadTestEventsListener extends QueueEventsHost {
	private readonly logger: Logger = new Logger(LoadTestEventsListener.name);

	public constructor(@Inject(LOAD_TEST_RECORDER) private readonly recorder: LoadTestEventsRecorder) {
		super();
	}

	@OnQueueEvent("active")
	public onActive({ jobId }: { readonly jobId: string }): Promise<void> {
		return this.record(jobId, () => this.recorder.started(jobId));
	}

	@OnQueueEvent("progress")
	public async onProgress({ jobId, data }: { readonly jobId: string; readonly data: JobProgress }): Promise<void> {
		const progress = LoadTestProgressSchema.safeParse(data);
		if (progress.success) {
			await this.record(jobId, () => this.recorder.progress(jobId, progress.data));
		}
	}

	/** BullMQ's `QueueEvents` JSON-parses the job's return value before emitting it (its typings say `string`). */
	@OnQueueEvent("completed")
	public onCompleted({ jobId, returnvalue }: { readonly jobId: string; readonly returnvalue: JsonValue }): Promise<void> {
		const outcome = LoadTestOutcomeSchema.safeParse(returnvalue);
		return this.record(jobId, () =>
			outcome.success ? this.recorder.finished(jobId, outcome.data) : this.recorder.failed(jobId, "The load runner returned an outcome this API does not understand"),
		);
	}

	@OnQueueEvent("failed")
	public onFailed({ jobId, failedReason }: { readonly jobId: string; readonly failedReason: string }): Promise<void> {
		return this.record(jobId, () => this.recorder.failed(jobId, failedReason));
	}

	/** Records one event; a failure is logged (the next event, or the outcome, records the run again). */
	private async record(runId: string, work: () => Promise<void>): Promise<void> {
		try {
			await work();
		} catch (error) {
			this.logger.error({ event: "load_test.record_failed", runId, ...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data) });
		}
	}
}
