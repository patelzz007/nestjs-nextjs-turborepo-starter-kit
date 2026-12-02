import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { PgListenConnection } from "../../../../../platform/infrastructure/database/pg-listen-connection";
import { AUDIT_RECORD_RETENTION_OPERATION } from "../../../application/ports/audit-retention.port";
import { auditTrailListenConnection } from "../../adapters/audit-trail-listen-connection";
import { PrismaAuditRetentionAdapter } from "../prisma-audit-retention.adapter";

const ACTOR: ActorContext = systemActor(AUDIT_RECORD_RETENTION_OPERATION, "job", null, "retention", null);
const CUTOFF = 1_700_000_000_000;
/** Rows one purge batch may remove. */
const BATCH_SIZE = 500;

describe("PrismaAuditRetentionAdapter", () => {
	it("counts the records past retention and under legal hold in a dry pass", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("$queryRaw", [{ affected: BigInt(12), held: BigInt(2) }]);

		await expect(new PrismaAuditRetentionAdapter(prisma.transactions()).count(ACTOR, "AUDIT_LOG", CUTOFF)).resolves.toEqual({ eligible: 12, held: 2 });
		expect(prisma.sqlOf("$queryRaw")).toEqual(["SELECT affected, held FROM public.app_purge_audit_batch(?, ?, ?::integer, ?)"]);
	});

	it("removes one batch and answers how many rows went", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("$queryRaw", [{ affected: BigInt(BATCH_SIZE), held: BigInt(0) }]);

		await expect(new PrismaAuditRetentionAdapter(prisma.transactions()).purgeBatch(ACTOR, "DATA_CHANGE_LOG", CUTOFF, BATCH_SIZE)).resolves.toBe(BATCH_SIZE);
	});

	it("records the run", async () => {
		const prisma = new RecordingPrisma();

		await new PrismaAuditRetentionAdapter(prisma.transactions()).recordRun(ACTOR, {
			target: "AUDIT_LOG",
			cutoff: CUTOFF,
			dryRun: false,
			deletedCount: 3,
			heldBackCount: 1,
			startedAt: CUTOFF,
			finishedAt: CUTOFF,
			outcome: "COMPLETED",
			failureReason: null,
		});

		expect(prisma.argsOf("retentionRun.create")).toMatchObject([{ data: { target: "AUDIT_LOG", cutoff: BigInt(CUTOFF), outcome: "COMPLETED" } }]);
	});
});

describe("auditTrailListenConnection", () => {
	it("opens a fresh session connection for each listening period, without connecting yet", () => {
		const open = auditTrailListenConnection(createTestTypedConfig());

		expect(open()).toBeInstanceOf(PgListenConnection);
		expect(open()).not.toBe(open());
	});
});
