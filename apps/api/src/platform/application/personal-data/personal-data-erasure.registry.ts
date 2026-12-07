import { Injectable } from "@nestjs/common";
import {
	PersonalDataErasureRegistry as KitPersonalDataErasureRegistry,
	type ErasureBlocker as KitErasureBlocker,
	type PersonalDataEraser as KitPersonalDataEraser,
} from "@kit/personal-data";
import type { AccountErasureGateway, AccountErasureSubject, PrivacyOperationNames } from "@kit/privacy";

import type { SystemOperationName } from "../system-operation-names";

// The registry is @kit/personal-data's; here it is bound to this product's erasure subject and identity's account gateway (ADR 077).

/**
 * The account-erasure operations. Cross-context (privacy runs them; identity's erasure pieces run under them), so
 * they are named once here, beside the seam both contexts already share.
 */
// Named here (this product's catalogue is the authority); the type makes each the name @kit/privacy runs as.
export const ACCOUNT_ERASURE_REQUEST_OPERATION: SystemOperationName & PrivacyOperationNames["request"] = "privacy.account.erasure.request";
export const ACCOUNT_ERASE_OPERATION: SystemOperationName & PrivacyOperationNames["erase"] = "privacy.account.erase";

/** Whose account an erasure is about, and the system actor it runs as (`privacy.account.erase`). */
export type ErasureSubject = AccountErasureSubject<SystemOperationName>;

/**
 * One context's part of account erasure (ADR 077): removes or ends its own rows about the person (the "ERASE"
 * class of `prisma/personal-data.ts`) and clears copied personal values in rows it keeps ("ANONYMISE").
 */
export type PersonalDataEraser = KitPersonalDataEraser<ErasureSubject>;

/** Something that stops an erasure until it is resolved (owning a tenant, an open MFA recovery, a pending payment). */
export type ErasureBlocker = KitErasureBlocker;

/** What account erasure needs from identity, which owns the account. */
export type ErasureAccountGateway = AccountErasureGateway<SystemOperationName>;

/** Said when erasure runs before identity provided its gateway: a wiring error. */
export const MISSING_ERASURE_GATEWAY_MESSAGE = "No erasure account gateway: IdentityModule must provide it";

/**
 * Every context registers its eraser and its blockers here from its module's `onModuleInit`, and identity
 * provides the account gateway, so the privacy context carries out an erasure without importing any context.
 */
@Injectable()
export class PersonalDataErasureRegistry extends KitPersonalDataErasureRegistry<ErasureSubject, ErasureAccountGateway> {
	public constructor() {
		super({ missingGatewayMessage: MISSING_ERASURE_GATEWAY_MESSAGE });
	}
}
