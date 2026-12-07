import { RequestStartMiddleware, TrustedProxies } from "@kit/http/request-info";
import { Inject, Injectable, type NestMiddleware } from "@nestjs/common";

import { TypedConfigService } from "../../../../config/typed-config.service";
import { RequestContextService } from "../../../infrastructure/context/request-context";

/**
 * Request start: opens the API's request context (ADR 017) for everything that runs after it — guards, interceptors,
 * handlers, services — with the correlation id, client IP, User-Agent and CDN edge location, and echoes the
 * correlation id in `X-Correlation-Id`. The mechanism is `@kit/http/request-info`'s `RequestStartMiddleware`; this
 * binds it to the API's context and its trusted-proxy configuration.
 *
 * **How to use:** `consumer.apply(RequestContextMiddleware).forRoutes("*")` (AppModule, and test modules).
 * **Where to use:** the first middleware of the API.
 * **Design:** a Nest binding (DI) of the kit's Template Method; Liskov — it is the kit middleware.
 */
@Injectable()
export class RequestContextMiddleware extends RequestStartMiddleware implements NestMiddleware {
	public constructor(@Inject(RequestContextService) requestContext: Pick<RequestContextService, "run">, @Inject(TypedConfigService) config: Pick<TypedConfigService, "http">) {
		super(requestContext, new TrustedProxies(config.http.trustedProxies));
	}
}
