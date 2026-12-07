// ============================================
// infrastructure/persistence/prisma-load-test.repository.ts — load-test runs (split out by plan item A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: implements `LoadTestRepository` on the transaction it is given.
//   - Data Mapper: `toRun` maps the row (validating its JSON columns with the shared zod schemas), with the
//     requester's name joined in one batched read.

import type { LoadTestRun as LoadTestRunRow } from "@prisma/client";
import { LoadTestMixWeightsSchema, LoadTestScenarioSchema, OPS_ERROR_MAX_LENGTH, type EpochMs, type LoadTestPoint, type LoadTestStepStat } from "@workspace/shared";

import type { LoadTestRepository, LoadTestRunRecord, NewLoadTestRun } from "../../application/ports/operations-repositories.port";
import { epoch, epochOrNull, LIVE, type Db } from "./ops-row-mapping";

/** `LoadTestRun.abortReason` is `VarChar(300)`. */
const ABORT_REASON_MAX_LENGTH = 300;
/** The newest runs a list shows. */
const LOAD_TEST_LIST_LIMIT = 100;
/** A run's requester whose user row is no longer found. */
const UNKNOWN_REQUESTER = "Unknown";

function toRun(row: LoadTestRunRow, requestedByName: string): LoadTestRunRecord {
	const weights = row.mixWeights === null ? null : LoadTestMixWeightsSchema.parse(row.mixWeights);
	return {
		id: row.id,
		name: row.name,
		target: row.target,
		scenario: row.scenario === null ? null : LoadTestScenarioSchema.parse(row.scenario),
		endpoint: row.endpoint,
		mixWeights: weights,
		shape: row.shape,
		virtualUsers: row.virtualUsers,
		requestsPerSecond: row.requestsPerSecond,
		durationSeconds: row.durationSeconds,
		thresholdP95Ms: row.thresholdP95Ms,
		thresholdErrorPercent: row.thresholdErrorPercent,
		status: row.status,
		requestedById: row.requestedById,
		requestedByName,
		createdAt: epoch(row.createdAt),
		startedAt: epochOrNull(row.startedAt),
		finishedAt: epochOrNull(row.finishedAt),
		abortReason: row.abortReason,
		abortRequestedAt: epochOrNull(row.abortRequestedAt),
		totalRequests: row.totalRequests,
		failedRequests: row.failedRequests,
		p50Ms: row.p50Ms,
		p95Ms: row.p95Ms,
		p99Ms: row.p99Ms,
		peakRps: row.peakRps,
		error: row.error,
	};
}

/** Load-test runs: queued, run (with per-second points and per-step stats), aborted and finished. */
export class PrismaLoadTestRepository implements LoadTestRepository {
	public constructor(private readonly db: Db) {}

	public async list(): Promise<readonly LoadTestRunRecord[]> {
		return this.withNames(await this.db.loadTestRun.findMany({ where: LIVE, orderBy: { createdAt: "desc" }, take: LOAD_TEST_LIST_LIMIT }));
	}

	public async find(runId: string): Promise<LoadTestRunRecord | null> {
		const row = await this.db.loadTestRun.findFirst({ where: { id: runId, ...LIVE } });
		return row === null ? null : this.recordOf(row);
	}

	public async findActive(): Promise<LoadTestRunRecord | null> {
		const row = await this.db.loadTestRun.findFirst({ where: { status: { in: ["QUEUED", "RUNNING"] }, ...LIVE }, orderBy: { createdAt: "desc" } });
		return row === null ? null : this.recordOf(row);
	}

	public async create(run: NewLoadTestRun): Promise<LoadTestRunRecord> {
		const row = await this.db.loadTestRun.create({
			data: {
				name: run.name,
				target: run.target,
				scenario: run.scenario,
				endpoint: run.endpoint,
				...(run.mixWeights === null ? {} : { mixWeights: run.mixWeights }),
				shape: run.shape,
				virtualUsers: run.virtualUsers,
				requestsPerSecond: run.requestsPerSecond,
				durationSeconds: run.durationSeconds,
				thresholdP95Ms: run.thresholdP95Ms,
				thresholdErrorPercent: run.thresholdErrorPercent,
				status: "QUEUED",
				requestedById: run.requestedById,
			},
		});
		return this.recordOf(row);
	}

	public async markRunning(runId: string, now: EpochMs): Promise<void> {
		await this.db.loadTestRun.updateMany({ where: { id: runId, status: "QUEUED" }, data: { status: "RUNNING", startedAt: BigInt(now) } });
	}

	public async requestAbort(runId: string, reason: string, now: EpochMs): Promise<LoadTestRunRecord> {
		const row = await this.db.loadTestRun.update({ where: { id: runId }, data: { abortRequestedAt: BigInt(now), abortReason: reason.slice(0, ABORT_REASON_MAX_LENGTH) } });
		return this.recordOf(row);
	}

	public async recordProgress(runId: string, points: readonly LoadTestPoint[], steps: readonly LoadTestStepStat[]): Promise<void> {
		for (const point of points) {
			const data = {
				at: BigInt(point.at),
				virtualUsers: point.virtualUsers,
				requests: point.requests,
				failures: point.failures,
				p50Ms: point.p50Ms,
				p95Ms: point.p95Ms,
				p99Ms: point.p99Ms,
			};
			await this.db.loadTestPoint.upsert({ where: { runId_second: { runId, second: point.second } }, create: { runId, second: point.second, ...data }, update: data });
		}
		for (const step of steps) {
			const data = { requests: step.requests, failures: step.failures, p50Ms: step.p50Ms, p95Ms: step.p95Ms, p99Ms: step.p99Ms };
			await this.db.loadTestStepStat.upsert({ where: { runId_step: { runId, step: step.step } }, create: { runId, step: step.step, ...data }, update: data });
		}
	}

	public async finish(
		runId: string,
		outcome: {
			readonly status: "PASSED" | "FAILED" | "ABORTED" | "ERROR";
			readonly at: EpochMs;
			readonly abortReason: string | null;
			readonly error: string | null;
			readonly totals: {
				readonly requests: number;
				readonly failures: number;
				readonly p50Ms: number | null;
				readonly p95Ms: number | null;
				readonly p99Ms: number | null;
				readonly peakRps: number | null;
			};
		},
	): Promise<void> {
		// Only a run still queued or running ends: every API instance hears the runner's outcome, and the
		// first one to record it wins (the rest change nothing).
		await this.db.loadTestRun.updateMany({
			where: { id: runId, status: { in: ["QUEUED", "RUNNING"] } },
			data: {
				status: outcome.status,
				finishedAt: BigInt(outcome.at),
				...(outcome.abortReason === null ? {} : { abortReason: outcome.abortReason.slice(0, ABORT_REASON_MAX_LENGTH) }),
				error: outcome.error?.slice(0, OPS_ERROR_MAX_LENGTH) ?? null,
				totalRequests: outcome.totals.requests,
				failedRequests: outcome.totals.failures,
				p50Ms: outcome.totals.p50Ms,
				p95Ms: outcome.totals.p95Ms,
				p99Ms: outcome.totals.p99Ms,
				peakRps: outcome.totals.peakRps,
			},
		});
	}

	public async points(runId: string): Promise<readonly LoadTestPoint[]> {
		const rows = await this.db.loadTestPoint.findMany({ where: { runId, ...LIVE }, orderBy: { second: "asc" } });
		return rows.map((row) => ({
			second: row.second,
			at: epoch(row.at),
			virtualUsers: row.virtualUsers,
			requests: row.requests,
			failures: row.failures,
			p50Ms: row.p50Ms,
			p95Ms: row.p95Ms,
			p99Ms: row.p99Ms,
		}));
	}

	public async steps(runId: string): Promise<readonly LoadTestStepStat[]> {
		const rows = await this.db.loadTestStepStat.findMany({ where: { runId, ...LIVE }, orderBy: { step: "asc" } });
		return rows.map((row) => ({ step: row.step, requests: row.requests, failures: row.failures, p50Ms: row.p50Ms, p95Ms: row.p95Ms, p99Ms: row.p99Ms }));
	}

	private async withNames(rows: readonly LoadTestRunRow[]): Promise<LoadTestRunRecord[]> {
		const names = await this.requesterNames(rows);
		return rows.map((row) => toRun(row, names.get(row.requestedById) ?? UNKNOWN_REQUESTER));
	}

	private async recordOf(row: LoadTestRunRow): Promise<LoadTestRunRecord> {
		return toRun(row, (await this.requesterNames([row])).get(row.requestedById) ?? UNKNOWN_REQUESTER);
	}

	/** Who started each run (every run has a requester; one no longer found reads "Unknown"). */
	private async requesterNames(rows: readonly LoadTestRunRow[]): Promise<ReadonlyMap<string, string>> {
		const ids: string[] = [...new Set(rows.map((row) => row.requestedById))];
		const users = ids.length === 0 ? [] : await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
		return new Map<string, string>(users.map((user): [string, string] => [user.id, user.fullName]));
	}
}
