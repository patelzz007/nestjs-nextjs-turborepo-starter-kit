import { Logger } from "@nestjs/common";
import { AccountErasureService as KitAccountErasureService, type AccountErasureServiceDependencies } from "@kit/privacy";

import type { SystemOperationName } from "../../../../platform/application/system-operation-names";

// The erasure flow is @kit/privacy's (ADR 077); here it is bound to this product's operations and logs through Nest.
export { ACCOUNT_ERASURE_GRACE_MS, ERASURES_PER_RUN, toAccountErasureResponse, type ErasureRun } from "@kit/privacy";

/** What the service needs from this product: the store, the registry, the clock and the id generator. */
export type AppAccountErasureServiceDependencies = Omit<AccountErasureServiceDependencies<SystemOperationName>, "log">;

/** Account erasure for this product: the kit's flow, a failed erasure logged by the Nest logger. */
export class AccountErasureService extends KitAccountErasureService<SystemOperationName> {
	public constructor(deps: AppAccountErasureServiceDependencies) {
		super({ ...deps, log: new Logger(AccountErasureService.name) });
	}
}
