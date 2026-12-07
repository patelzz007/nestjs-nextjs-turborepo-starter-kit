import { Inject, Injectable } from "@nestjs/common";
import { FixedTenantSource as KitFixedTenantSource } from "@kit/tenancy";
import type { TenantLifecycleState } from "@workspace/shared";

import { TenancyConfigService } from "../../../config/tenancy.config";
import { PrismaTenantRouteLookup } from "./prisma-tenant-route.lookup";
import type { TenantRouteLookup } from "../../application/tenancy/tenant-source.port";

/** Single mode (`@kit/tenancy`): a `:tenantSlug` may only name the boot-verified `DEFAULT_TENANT_ID`. */
@Injectable()
export class FixedTenantSource extends KitFixedTenantSource<TenantLifecycleState> {
	public constructor(tenancy: TenancyConfigService, @Inject(PrismaTenantRouteLookup) lookup: TenantRouteLookup) {
		super(lookup, (): string => tenancy.defaultTenantId());
	}
}
