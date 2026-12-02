import { Inject, Injectable } from "@nestjs/common";
import type { PermissionAuditLog, Prisma } from "@prisma/client";
import { AuditLogEntrySchema, epochMs, type AuditLogActor, type AuditLogEntry, type AuditLogQueryInput, type PaginatedServiceResult } from "@workspace/shared";

import { actingUserId, type ActorContext } from "../../../../platform/application/actor-context";
import { mapListResult, toPaginatedServiceResult } from "../../../../platform/infrastructure/persistence/list-page";
import type { SystemOperationRunner } from "../../../../prisma/system-operation-runner";
import { TenantTransactionService } from "../../../../prisma/tenant-transaction.service";
import { AUDIT_LOG_READ_OPERATION } from "../../application/ports/authorization.tokens";
import type { PermissionAuditLogReadPort } from "../../application/ports/rbac-read.port";
import { PermissionAuditLogRepository } from "../persistence/prisma-permission-audit-log.read-repository";

/** The stored actor (`actorKind` + `actorId`) as the contract's discriminated union. Exhaustive: a new kind does not compile until it is mapped. */
export function toAuditLogActor(row: Pick<PermissionAuditLog, "actorKind" | "actorId" | "impersonatorId">): AuditLogActor {
	switch (row.actorKind) {
		case "USER":
			return { kind: "USER", userId: row.actorId, impersonatorId: row.impersonatorId };
		case "SYSTEM_OPERATION":
			return { kind: "SYSTEM_OPERATION", operation: row.actorId };
	}
}

/** A persistence row → the public `AuditLogEntry` contract (bigint epochs → numbers, internals dropped). */
export function toAuditLogEntry(row: PermissionAuditLog): AuditLogEntry {
	return AuditLogEntrySchema.parse({
		id: row.id,
		actor: toAuditLogActor(row),
		targetUserId: row.targetUserId,
		targetRoleId: row.targetRoleId,
		permissionId: row.permissionId,
		action: row.action,
		detail: row.detail,
		createdAt: epochMs(Number(row.createdAt)),
		updatedAt: epochMs(Number(row.updatedAt)),
	});
}

/** `GET /admin/audit`: the bypass-only table is read under `authorization.audit_log.read`, after the `AUDIT_LOG:READ` check. */
@Injectable()
export class PermissionAuditLogReader implements PermissionAuditLogReadPort {
	private readonly repository: PermissionAuditLogRepository = new PermissionAuditLogRepository();

	public constructor(@Inject(TenantTransactionService) private readonly tenantTx: SystemOperationRunner) {}

	public async list(actor: ActorContext, query: AuditLogQueryInput): Promise<PaginatedServiceResult<AuditLogEntry>> {
		const actorUserId: string | null = actingUserId(actor);
		const result = await this.tenantTx.withSystemOperation(
			{ operation: AUDIT_LOG_READ_OPERATION, reason: "Admin audit viewer list", actorUserId },
			async (tx: Prisma.TransactionClient) => this.repository.list(query, tx),
		);
		return toPaginatedServiceResult(mapListResult(result, toAuditLogEntry), query);
	}
}
