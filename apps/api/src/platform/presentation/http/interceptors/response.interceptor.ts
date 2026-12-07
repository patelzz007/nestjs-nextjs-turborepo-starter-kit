import { ResponseInterceptor as KitResponseInterceptor } from "@kit/http";
import { Inject, Injectable, type NestInterceptor } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { RequestContextService } from "../../../infrastructure/context/request-context";

/**
 * The response envelope (ADR 022) is @kit/http's; this binds it to the API's request context, which supplies every
 * envelope's correlation id.
 */
@Injectable()
export class ResponseInterceptor extends KitResponseInterceptor implements NestInterceptor {
	public constructor(
		@Inject(Reflector) reflector: Pick<Reflector, "get" | "getAllAndOverride">,
		@Inject(RequestContextService) requestContext: Pick<RequestContextService, "resolveCorrelationId">,
	) {
		super(reflector, requestContext);
	}
}
