import type { FileCategory, MembershipRole } from "@workspace/shared";

import { FILES_AUTHORIZATION_OPERATION } from "../../../../platform/application/shared-system-operations";
import type { SystemOperationRunner } from "../../../../prisma/system-operation-runner";
import type { FileCategoryAccessRule } from "../../../files/public-api";
import type { MembershipRoleLookupPort, MerchantCapabilityGatePort, TenantFileAccessPort, TenantFileCapabilities } from "../../application/ports/tenant-file-access.port";
import { TenantFileAccessRule } from "../../application/services/tenant-file-access.rule";

/** The live membership of the caller, read under {@link FILES_AUTHORIZATION_OPERATION}. */
class PrismaMembershipRoleLookup implements MembershipRoleLookupPort {
	public constructor(private readonly transactions: SystemOperationRunner) {}

	public async activeRole(userId: string, tenantId: string): Promise<MembershipRole | null> {
		const membership = await this.transactions.withSystemOperation(
			{ operation: FILES_AUTHORIZATION_OPERATION, reason: "Resolve the caller's tenant role for a file operation", actorUserId: userId },
			async (tx) =>
				tx.membership.findFirst({
					where: { userId, tenantId, status: "ACTIVE", isDeleted: false, tenant: { isDeleted: false } },
					select: { role: true },
				}),
		);
		return membership?.role ?? null;
	}
}

/**
 * {@link TenantFileAccessPort} over the membership table and the merchant capability gate: the same audited
 * capability check every merchant route uses (`TenantRewardAuthService`, ADR 067: role, grant, share).
 */
export class TenantFileAccessAdapter implements TenantFileAccessPort {
	private readonly memberships: MembershipRoleLookupPort;

	public constructor(
		transactions: SystemOperationRunner,
		private readonly gate: MerchantCapabilityGatePort,
	) {
		this.memberships = new PrismaMembershipRoleLookup(transactions);
	}

	public ruleFor(categories: readonly FileCategory[], capabilities: TenantFileCapabilities): FileCategoryAccessRule {
		return new TenantFileAccessRule(categories, capabilities, this.memberships, this.gate);
	}
}
