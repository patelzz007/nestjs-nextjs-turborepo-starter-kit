import { Inject, Injectable } from "@nestjs/common";
import { RouteTenantSource as KitRouteTenantSource } from "@kit/tenancy";
import type { TenantLifecycleState } from "@workspace/shared";

import { CachedTenantRouteLookup } from "./cached-tenant-route.lookup";
import type { TenantRouteLookup } from "../../application/tenancy/tenant-source.port";

/** Multi mode (`@kit/tenancy`): the tenant is the `:tenantSlug` segment, read through the cached route lookup. */
@Injectable()
export class RouteTenantSource extends KitRouteTenantSource<TenantLifecycleState> {
	public constructor(@Inject(CachedTenantRouteLookup) lookup: TenantRouteLookup) {
		super(lookup);
	}
}
