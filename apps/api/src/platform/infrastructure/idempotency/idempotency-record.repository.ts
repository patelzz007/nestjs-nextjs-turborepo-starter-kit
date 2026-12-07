import { Inject, Injectable } from "@nestjs/common";
import type { IdempotencyLease, IdempotencyRecordKey, IdempotencyRecordSnapshot, IdempotencyRecordStore } from "@kit/idempotency";
import { Prisma } from "@prisma/client";
import { JsonValueSchema, type JsonObject } from "@workspace/shared";

import { parsePrismaInputJson } from "../utils/prisma-json";
import { TenantTransactionService } from "../../../prisma/tenant-transaction.service";
import { IDEMPOTENCY_RETENTION_OPERATION, IDEMPOTENCY_SYSTEM_OPERATION } from "./idempotency.constants";

/** Transaction client handed to `withSystemOperation` handlers (derived — the service does not export it). */
type SystemTransactionClient = Parameters<Parameters<TenantTransactionService["withSystemOperation"]>[1]>[0];

/** Prisma: unique constraint violated — another request inserted the same (scope, key) first. */
const PRISMA_UNIQUE_CONSTRAINT_VIOLATION = "P2002";

/**
 * Prisma access for `PlatformResourceIdempotencyRecord`: @kit/idempotency's record store (ADR 061).
 *
 * The table is RLS bypass-only (prisma/security/manifest-index.ts), so every
 * statement runs in its own transaction under the allowlisted
 * `http.idempotency` system operation. Requests never delete rows: an
 * expired row (lease or replay window over) is taken over in place. Only the
 * retention job (`IdempotencyRetentionService`) deletes, and only rows expired
 * for longer than its grace period, under `idempotency.retention`.
 */
@Injectable()
export class IdempotencyRecordRepository implements IdempotencyRecordStore {
	public constructor(@Inject(TenantTransactionService) private readonly tenantTx: Pick<TenantTransactionService, "withSystemOperation">) {}

	/** Insert an IN_PROGRESS row owned by `lease`. Returns `false` when the (scope, key) row already exists. */
	public async tryAcquire(key: IdempotencyRecordKey, lease: IdempotencyLease, leaseExpiresAtEpochMs: number, nowEpochMs: number): Promise<boolean> {
		try {
			await this.run("Acquire idempotency key", async (tx) =>
				tx.platformResourceIdempotencyRecord.create({
					data: {
						scope: key.scope,
						idempotencyKey: key.idempotencyKey,
						requestHash: lease.requestHash,
						leaseToken: lease.token,
						status: "IN_PROGRESS",
						expiresAt: BigInt(leaseExpiresAtEpochMs),
						createdAt: BigInt(nowEpochMs),
						updatedAt: BigInt(nowEpochMs),
					},
				}),
			);
			return true;
		} catch (error) {
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === PRISMA_UNIQUE_CONSTRAINT_VIOLATION) {
				return false;
			}
			throw error;
		}
	}

	public async find(key: IdempotencyRecordKey): Promise<IdempotencyRecordSnapshot | null> {
		const row = await this.run("Read idempotency key", async (tx) =>
			tx.platformResourceIdempotencyRecord.findUnique({
				where: { scope_idempotencyKey: { scope: key.scope, idempotencyKey: key.idempotencyKey } },
				select: { requestHash: true, status: true, responseBody: true, expiresAt: true },
			}),
		);
		if (row === null) {
			return null;
		}
		return {
			requestHash: row.requestHash,
			status: row.status,
			responseBody: row.responseBody === null ? null : JsonValueSchema.parse(row.responseBody),
			expiresAtEpochMs: Number(row.expiresAt),
		};
	}

	/**
	 * Atomically claim an EXPIRED row for a new lease (conditional update —
	 * race-safe: of two concurrent takeovers exactly one sees `count === 1`).
	 * The new fencing token invalidates whatever the previous holder still has.
	 */
	public async takeOverExpired(key: IdempotencyRecordKey, lease: IdempotencyLease, leaseExpiresAtEpochMs: number, nowEpochMs: number): Promise<boolean> {
		const result = await this.run("Take over expired idempotency key", async (tx) =>
			tx.platformResourceIdempotencyRecord.updateMany({
				where: { scope: key.scope, idempotencyKey: key.idempotencyKey, expiresAt: { lte: BigInt(nowEpochMs) } },
				data: {
					requestHash: lease.requestHash,
					leaseToken: lease.token,
					status: "IN_PROGRESS",
					responseBody: Prisma.DbNull,
					expiresAt: BigInt(leaseExpiresAtEpochMs),
					updatedAt: BigInt(nowEpochMs),
				},
			}),
		);
		return result.count === 1;
	}

	/**
	 * Store the response of the request that holds the lease. The lease is
	 * ENFORCED: the row must still carry this request's fencing token, still be
	 * IN_PROGRESS, and the lease must not have expired. Returns `false` when the
	 * lease was lost (expired or taken over).
	 */
	public async complete(key: IdempotencyRecordKey, lease: IdempotencyLease, responseBody: JsonObject, retainUntilEpochMs: number, nowEpochMs: number): Promise<boolean> {
		const result = await this.run("Store idempotent response", async (tx) =>
			tx.platformResourceIdempotencyRecord.updateMany({
				where: {
					scope: key.scope,
					idempotencyKey: key.idempotencyKey,
					leaseToken: lease.token,
					requestHash: lease.requestHash,
					status: "IN_PROGRESS",
					expiresAt: { gt: BigInt(nowEpochMs) },
				},
				data: { status: "COMPLETED", responseBody: parsePrismaInputJson(responseBody), expiresAt: BigInt(retainUntilEpochMs), updatedAt: BigInt(nowEpochMs) },
			}),
		);
		return result.count === 1;
	}

	/**
	 * Free the lease early (the request failed) by expiring it now — the next
	 * attempt takes it over. Only the current holder can release; returns
	 * `false` when the lease had already moved on.
	 */
	public async release(key: IdempotencyRecordKey, lease: IdempotencyLease, nowEpochMs: number): Promise<boolean> {
		const result = await this.run("Release idempotency key", async (tx) =>
			tx.platformResourceIdempotencyRecord.updateMany({
				where: { scope: key.scope, idempotencyKey: key.idempotencyKey, leaseToken: lease.token, status: "IN_PROGRESS" },
				data: { expiresAt: BigInt(nowEpochMs), updatedAt: BigInt(nowEpochMs) },
			}),
		);
		return result.count === 1;
	}

	/**
	 * Delete up to `batchSize` records whose `expiresAt` is before
	 * `cutoffEpochMs` (oldest first, via the `expiresAt` index). Returns the
	 * number deleted. Race-safe against a concurrent takeover: the DELETE
	 * re-checks `expiresAt` on the row it locks, so a row that a request just
	 * took over (new lease in the future) is never deleted.
	 */
	public async deleteExpiredBefore(cutoffEpochMs: number, batchSize: number): Promise<number> {
		const cutoff = BigInt(cutoffEpochMs);
		return this.tenantTx.withSystemOperation(
			{ operation: IDEMPOTENCY_RETENTION_OPERATION, reason: "Purge expired idempotency records", actorUserId: null },
			async (tx): Promise<number> => {
				const expired = await tx.platformResourceIdempotencyRecord.findMany({
					where: { expiresAt: { lt: cutoff } },
					orderBy: { expiresAt: "asc" },
					take: batchSize,
					select: { id: true },
				});
				if (expired.length === 0) {
					return 0;
				}
				const result = await tx.platformResourceIdempotencyRecord.deleteMany({
					where: { id: { in: expired.map((row): string => row.id) }, expiresAt: { lt: cutoff } },
				});
				return result.count;
			},
		);
	}

	private async run<T>(reason: string, handler: (tx: SystemTransactionClient) => Promise<T>): Promise<T> {
		return this.tenantTx.withSystemOperation({ operation: IDEMPOTENCY_SYSTEM_OPERATION, reason, actorUserId: null }, handler);
	}
}
