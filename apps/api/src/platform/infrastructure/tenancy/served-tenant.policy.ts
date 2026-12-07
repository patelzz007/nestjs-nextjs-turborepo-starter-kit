import { Inject, Injectable } from "@nestjs/common";
import { ModeServedTenantPolicy as KitModeServedTenantPolicy } from "@kit/tenancy";

import { TenancyConfigService } from "../../../config/tenancy.config";

/** Multi mode serves every tenant; single mode serves only `DEFAULT_TENANT_ID` (`@kit/tenancy`). */
@Injectable()
export class ModeServedTenantPolicy extends KitModeServedTenantPolicy {
	public constructor(@Inject(TenancyConfigService) tenancy: Pick<TenancyConfigService, "mode" | "defaultTenantId">) {
		super(tenancy);
	}
}
