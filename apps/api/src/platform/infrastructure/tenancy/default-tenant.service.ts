import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { verifyDefaultTenant } from "@kit/tenancy";

import { TenancyConfigService } from "../../../config/tenancy.config";
import { decideTenantLifecycle } from "../../../contexts/tenancy/public-api";
import type { TenantRouteLookup, TenantRouteRecord } from "../../application/tenancy/tenant-source.port";
import { PrismaTenantRouteLookup } from "./prisma-tenant-route.lookup";

/** The refusal an operator reads when `DEFAULT_TENANT_ID` does not name a servable tenant. */
export function defaultTenantMissingMessage(tenantId: string): string {
	return `DEFAULT_TENANT_ID=${tenantId} does not name a live tenant. Single-tenant mode (TENANCY_ENABLED off) needs the id of a real tenant — run \`pnpm db:seed\` or set it to an existing tenant's id.`;
}

/** Whether the lifecycle rule (C1) would serve the tenant at all: a `DELETED` lifecycle would not. */
function isServable(tenant: TenantRouteRecord): boolean {
	return decideTenantLifecycle({ lifecycleState: tenant.lifecycleState, isDeleted: false, route: "lifecycle", membershipStatus: "ACTIVE" }).kind !== "not_found";
}

/**
 * Boot check of a single-tenant deployment (`@kit/tenancy`'s `verifyDefaultTenant`): `DEFAULT_TENANT_ID` must name a
 * tenant the lifecycle rule would serve — a soft-deleted row or a `DELETED` lifecycle refuses to start (a
 * `DefaultTenantMissingError`), rather than boot and answer 404 to every request. A suspended or provisioning tenant
 * boots: its lifecycle routes still serve. In multi-tenant mode it does nothing.
 */
@Injectable()
export class DefaultTenantService implements OnModuleInit {
	private readonly logger: Logger = new Logger(DefaultTenantService.name);

	public constructor(
		private readonly tenancy: TenancyConfigService,
		@Inject(PrismaTenantRouteLookup) private readonly lookup: TenantRouteLookup,
	) {}

	public async onModuleInit(): Promise<void> {
		const tenantId = await verifyDefaultTenant({ tenancy: this.tenancy, lookup: this.lookup, isServable, missingMessage: defaultTenantMissingMessage });
		if (tenantId !== null) {
			this.logger.log(`Single-tenant mode serving tenant ${tenantId}`);
		}
	}
}
