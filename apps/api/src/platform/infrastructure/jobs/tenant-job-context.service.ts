import { Inject, Injectable } from "@nestjs/common";
import { signTenantJobContext, UnverifiedTenantJobError, verifyTenantJobContext, type TenantJobSigningKey } from "@kit/jobs";
import type { TenantJobContext } from "@workspace/shared";

import { TypedConfigService } from "../../../config/typed-config.service";
import { RequestContextService } from "../context/request-context";

/**
 * HMAC-signs tenant job contexts so a queue worker can trust the tenant a job claims (`@kit/messaging`'s signing).
 * There is NO default secret: without `TENANT_JOB_HMAC_SECRET`, `sign` throws and `verify` rejects everything
 * (fail closed).
 */
@Injectable()
export class TenantJobContextService {
	private readonly key: TenantJobSigningKey;

	public constructor(
		@Inject(TypedConfigService) config: Pick<TypedConfigService, "encryption">,
		@Inject(RequestContextService) private readonly requestContext: Pick<RequestContextService, "run" | "bindTenant">,
	) {
		this.key = { secret: config.encryption.tenantJobHmacSecret, secretName: "TENANT_JOB_HMAC_SECRET" };
	}

	/**
	 * Runs a job for the tenant its context names, only once the context verifies (tenant isolation plan D.1).
	 * The work runs inside a context of its own carrying the job's correlation id and the VERIFIED tenant, so every
	 * log line it writes names that tenant; a context that does not verify throws before the work starts.
	 */
	public async runVerified<T>(context: TenantJobContext, work: () => Promise<T>): Promise<T> {
		if (!this.verify(context)) {
			throw new UnverifiedTenantJobError(context.purpose);
		}
		return this.requestContext.run({ correlationId: context.correlationId, ip: undefined, userAgent: undefined, edgeLocation: undefined }, async (): Promise<T> => {
			this.requestContext.bindTenant({ tenantId: context.tenantId });
			return work();
		});
	}

	public sign(context: Omit<TenantJobContext, "signature">): TenantJobContext {
		return signTenantJobContext(this.key, context);
	}

	public verify(context: TenantJobContext): boolean {
		return verifyTenantJobContext(this.key, context, Date.now());
	}
}
