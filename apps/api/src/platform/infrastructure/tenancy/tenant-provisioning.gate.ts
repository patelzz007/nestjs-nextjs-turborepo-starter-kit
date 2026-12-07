import { Inject, Injectable } from "@nestjs/common";
import { ModeTenantProvisioningGate as KitModeTenantProvisioningGate } from "@kit/tenancy";

import { TenancyConfigService } from "../../../config/tenancy.config";

/** Multi mode creates tenants from invites; single mode serves only its configured tenant (`@kit/tenancy`). */
@Injectable()
export class ModeTenantProvisioningGate extends KitModeTenantProvisioningGate {
	public constructor(@Inject(TenancyConfigService) tenancy: Pick<TenancyConfigService, "mode">) {
		super(tenancy);
	}
}
