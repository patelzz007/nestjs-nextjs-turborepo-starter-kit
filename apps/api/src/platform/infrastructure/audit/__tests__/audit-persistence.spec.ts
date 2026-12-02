import { Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { fastify, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import type { SystemDatabaseContext } from "../../../../prisma/tenant-context";
import { SystemCommandAuditEntrySchema, type SystemCommandAuditEntry } from "../../../application/ports/command-audit.port";
import { RequestContextService } from "../../context/request-context";
import { auditEntry, OCCURRED_AT } from "../../transaction-log/__tests__/transaction-log-fixtures";
import { DisabledTransactionLog } from "../../transaction-log/transaction-log.port";
import { AuditLogWriteError } from "../audit-log.errors";
import { toAuditLogCreateInput } from "../audit-log.mapper";
import { AUDIT_RECORD_OPERATION, AuditLogRepository } from "../audit-log.repository";
import { AuditTrailCommandAudit } from "../audit-trail-command-audit";
import { AuditTrailService } from "../audit-trail.service";

const ACTOR = "11111111-1111-4111-8111-111111111111";

const COMMAND: SystemCommandAuditEntry = SystemCommandAuditEntrySchema.parse({
	originKind: "job",
	originName: "claims.expire-referrer",
	commandName: "ExpireOverdueReferrerClaimsCommand",
	input: { actor: { kind: "system", reason: "Expire overdue referrer-credit reward claims" } },
	operation: "queue.claims.expire_referrer",
	tenantId: null,
	actorUserId: null,
	correlationId: "corr-job-1",
	outcome: "success",
	errorCode: null,
	error: null,
	durationMs: 3,
	occurredAt: OCCURRED_AT,
});

/** A request Fastify routed to the liveness probe, which is never audited. */
async function probeRequest(): Promise<FastifyRequest> {
	const app = fastify();
	const captured: FastifyRequest[] = [];
	app.get("/health/live", (request: FastifyRequest): Promise<object> => {
		captured.push(request);
		return Promise.resolve({});
	});
	await app.inject({ method: "GET", url: "/health/live" });
	await app.close();
	const [request] = captured;
	if (request === undefined) {
		throw new Error("Fastify did not route the probe request");
	}
	return request;
}

let prisma: RecordingPrisma;
let repository: AuditLogRepository;
let transactionLog: DisabledTransactionLog;
let auditTrail: AuditTrailService;

beforeEach(() => {
	prisma = new RecordingPrisma();
	repository = new AuditLogRepository(prisma.transactions());
	transactionLog = new DisabledTransactionLog();
	auditTrail = new AuditTrailService(repository, new RequestContextService(), transactionLog);
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("toAuditLogCreateInput", () => {
	it("maps every column, times as bigints and an absent JSON payload as SQL NULL", () => {
		const entry = auditEntry({ actorUserId: ACTOR, requestHeaders: { accept: "application/json" }, systemOperations: ["audit.http_request.record"] });

		expect(toAuditLogCreateInput(entry)).toMatchObject({
			correlationId: "corr-1",
			occurredAt: BigInt(OCCURRED_AT),
			completedAt: BigInt(entry.completedAt),
			actorUserId: ACTOR,
			requestHeaders: { accept: "application/json" },
			requestBody: Prisma.DbNull,
			responseBody: Prisma.DbNull,
			systemOperations: ["audit.http_request.record"],
		});
	});
});

describe("AuditLogRepository", () => {
	it("appends a row in its own system-operation transaction, or inside the caller's", async () => {
		const operations: string[] = [];
		const own = new AuditLogRepository({
			withSystemOperation: <T>(context: SystemDatabaseContext, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
				operations.push(`${context.operation}|${context.reason}|${String(context.actorUserId)}`);
				return work(prisma.client);
			},
		});
		const entry = auditEntry({ actorUserId: ACTOR });

		await own.append(entry);
		await own.appendInTransaction(prisma.client, entry);

		expect(operations).toStrictEqual([`${AUDIT_RECORD_OPERATION}|POST /api/v1/rewards SUCCEEDED|${ACTOR}`]);
		expect(prisma.argsOf("auditLog.create")).toStrictEqual([{ data: toAuditLogCreateInput(entry) }, { data: toAuditLogCreateInput(entry) }]);
	});
});

describe("AuditTrailService over the audit table", () => {
	it("writes nothing for a health probe, on success or failure", async () => {
		const request = await probeRequest();

		await auditTrail.recordSuccess(request, 200, { ok: true });
		await auditTrail.recordFailure(request, { status: 503, errorCode: "UNAVAILABLE", responseBody: null, cause: new Error("down") });

		expect(prisma.callsTo("auditLog.create")).toHaveLength(0);
	});

	it("refuses to acknowledge a system command whose row the table refused, logging the command", async () => {
		const errorLog = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => undefined);
		const recorded = vi.spyOn(transactionLog, "record");
		prisma.rejectWith("auditLog.create", new Error("audit table down"));

		await expect(auditTrail.recordSystemCommand(COMMAND)).rejects.toThrow(AuditLogWriteError);

		const [firstCall = []] = errorLog.mock.calls;
		const [logged] = firstCall;
		expect(logged).toMatchObject({ event: "audit.write_failed", phase: "system_command", entry: COMMAND });
		expect(recorded).not.toHaveBeenCalled();
	});

	it("records a system command through the command-audit port", async () => {
		await new AuditTrailCommandAudit(auditTrail).record(COMMAND);

		const [written] = prisma.argsOf("auditLog.create");
		expect(written).toMatchObject({ data: { correlationId: "corr-job-1", endpoint: "ExpireOverdueReferrerClaimsCommand", path: "job:claims.expire-referrer" } });
	});
});
