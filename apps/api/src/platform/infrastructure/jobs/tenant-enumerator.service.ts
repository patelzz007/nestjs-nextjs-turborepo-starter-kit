import { Inject, Injectable } from "@nestjs/common";

import { TenantTransactionService } from "../../../prisma/tenant-transaction.service";
import { TenantJobContextService } from "./tenant-job-context.service";

/** How long a signed tenant job context stays valid: five minutes. */
const TENANT_JOB_CONTEXT_TTL_MS = 300_000;

@Injectable()
export class TenantEnumeratorService {
	public constructor(
		@Inject(TenantTransactionService) private readonly tenantTx: Pick<TenantTransactionService, "withSystemOperation">,
		@Inject(TenantJobContextService) private readonly jobContext: Pick<TenantJobContextService, "sign">,
	) {}

	public async listActiveTenantIds(): Promise<string[]> {
		const rows = await this.tenantTx.withSystemOperation(
			{
				operation: "tenant.enumerate",
				reason: "Scheduler fan-out",
				actorUserId: null,
			},
			async (tx) =>
				tx.tenant.findMany({
					where: { lifecycleState: { in: ["ACTIVE", "RESTRICTED"] }, isDeleted: false },
					select: { id: true },
				}),
		);
		return rows.map((r) => r.id);
	}

	public buildTenantJobContext(tenantId: string, purpose: string): ReturnType<TenantJobContextService["sign"]> {
		const now = Date.now();
		return this.jobContext.sign({
			tenantId,
			initiatingActorId: null,
			purpose,
			correlationId: `${purpose}:${tenantId}:${String(now)}`,
			issuedAt: now,
			expiresAt: now + TENANT_JOB_CONTEXT_TTL_MS,
		});
	}
}
