import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { isBrowserClientType, MUTATION_INTENT_HEADER, MUTATION_INTENT_VALUE } from "@workspace/shared";
import type { FastifyRequest } from "fastify";

import { MutationIntentGuard as KitMutationIntentGuard } from "@kit/identity/nest";

import { TypedConfigService } from "../../../../../config/typed-config.service";
import { SKIP_MUTATION_INTENT_KEY } from "../decorators/skip-mutation-intent.decorator";
import { resolveRequestClientType } from "../client-type";

/** The header an integration or till sends its key in. */
const API_KEY_HEADER = "x-api-key";

/**
 * Enforces same-origin mutation intent for cookie-authenticated unsafe requests.
 * Bearer requests, `X-API-Key` requests and client type `mobile` (no ambient credential) are exempt.
 *
 * Validates `Origin` or `Referer` against the configured CORS allowlist and
 * requires the fixed `X-Mutation-Intent: same-origin` header from first-party clients.
 *
 * **How to use:** listed in the guard order; `@SkipMutationIntent()` opts a route out.
 * **Where to use:** the API's global guards.
 * **Design:** Inheritance — `@kit/identity`'s `MutationIntentGuard` with this product's skip metadata, client types,
 * intent header and CORS allowlist as its ports; restates `implements CanActivate` for the Nest lint plugin.
 */
@Injectable()
export class MutationIntentGuard extends KitMutationIntentGuard<FastifyRequest> implements CanActivate {
	/**
	 * Binds the kit guard to the reflector and the HTTP config.
	 *
	 * **How to use:** Nest injects both; tests pass stand-ins.
	 * **Where to use:** the guard order and guard tests.
	 * **Design:** Adapter — Nest's DI on one side, the kit's ports on the other.
	 */
	public constructor(@Inject(Reflector) reflector: Pick<Reflector, "getAllAndOverride">, @Inject(TypedConfigService) config: Pick<TypedConfigService, "http">) {
		super({
			isSkipped: (context: ExecutionContext): boolean => reflector.getAllAndOverride<boolean>(SKIP_MUTATION_INTENT_KEY, [context.getHandler(), context.getClass()]),
			// Client type `mobile` never authenticates with an ambient credential (ADR 029): nothing a forged request could ride on.
			usesAmbientCredentials: (request: FastifyRequest): boolean => isBrowserClientType(resolveRequestClientType(request)),
			allowedOrigins: (): readonly string[] => config.http.corsOrigins,
			intentHeader: MUTATION_INTENT_HEADER,
			intentValue: MUTATION_INTENT_VALUE,
			apiKeyHeader: API_KEY_HEADER,
		});
	}
}
