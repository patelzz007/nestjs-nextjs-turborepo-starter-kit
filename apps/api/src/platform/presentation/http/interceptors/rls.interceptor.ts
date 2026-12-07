import { Injectable, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";

import { RlsScopeInterceptor, type RequestRlsScope } from "@kit/database/nest";

import { RequestContextService } from "../../../infrastructure/context/request-context";
import { ActorContextFactory, type ResolvedRequestActor } from "../security/actor-context.factory";
import { PLATFORM_OPERATION_KEY } from "../security/decorators/platform-operation.decorator";
import { PUBLIC_OPERATION_KEY } from "../security/decorators/public-operation.decorator";
import { principalUserId, rlsContextForPrincipal, scopeTenantId } from "../security/request-principal";
import { rlsStorage, systemRlsContext, type RlsContext } from "../../../../prisma/rls-context";
import type { SystemOperation } from "../../../../prisma/system-operation.registry";

/**
 * A route declared both `@PlatformOperation` and `@PublicOperation`: a wiring bug, refused before any query runs.
 *
 * **How to use:** thrown by the API's request scope; fix the route to declare exactly one.
 * **Where to use:** never caught: a programming error found by the first request (and the route specs).
 * **Design:** Inheritance — an `Error` subclass with a precise message; SRP — reports one misconfiguration.
 */
export class ConflictingRouteOperationError extends Error {
	/**
	 * Names both operations.
	 *
	 * **How to use:** `new ConflictingRouteOperationError(platform, publicFlow)`.
	 * **Where to use:** {@link ApiRequestRlsScope} only.
	 * **Design:** SRP — builds the message.
	 */
	public constructor(platform: SystemOperation, publicFlow: SystemOperation) {
		super(`A route declares both @PlatformOperation("${platform}") and @PublicOperation("${publicFlow}"); declare exactly one.`);
		this.name = "ConflictingRouteOperationError";
	}
}

/**
 * The API's RLS scope per request — one decision, from which both the database scope and the handler's actor derive:
 *
 * - every user, including a platform superadmin → the user's own tenant scope (no bypass)
 * - a route naming `@PlatformOperation` or `@PublicOperation` → that one operation (its declared tables only)
 * - verified merchant API key → `api_key` machine principal of the key's own tenant (and store)
 * - authenticated user → scoped to the user and the **server-verified** tenant
 * - refresh-token request → scoped to the token subject
 * - anonymous → no user, no bypass (only publicly visible rows)
 *
 * The tenant id is never read from raw client input here: it comes from the request context's tenant (ADR 017), which
 * `AuthorizationGuard` binds only after verifying the caller's active membership. A system-operation scope is also
 * recorded on the request, so its audit entry names every RLS bypass it ran under.
 *
 * **How to use:** constructed by {@link RlsInterceptor}; tests reach it through the interceptor.
 * **Where to use:** the API's RLS interceptor only.
 * **Design:** Strategy — implements `@kit/database`'s `RequestRlsScope` (the kit runs the scope, the API decides
 * it: OCP); SRP — the decision and its two side effects (bind the actor, record the operation) live here only.
 */
export class ApiRequestRlsScope implements RequestRlsScope<RlsContext> {
	/**
	 * Binds the decision to the API's metadata reader, request context and actor factory.
	 *
	 * **How to use:** `new ApiRequestRlsScope(reflector, requestContext, actors)`.
	 * **Where to use:** {@link RlsInterceptor}'s constructor.
	 * **Design:** DIP — all three collaborators are injected.
	 */
	public constructor(
		private readonly reflector: Reflector,
		private readonly requestContext: RequestContextService,
		private readonly actors: ActorContextFactory,
	) {}

	/**
	 * The request's RLS context (see the class rules), after binding its actor to the request context.
	 *
	 * **How to use:** called by the kit interceptor once per request.
	 * **Where to use:** the interceptor only.
	 * **Design:** SRP — one decision per request.
	 */
	public scopeFor(context: ExecutionContext): RlsContext {
		const request: FastifyRequest = context.switchToHttp().getRequest<FastifyRequest>();
		const routeOperation: SystemOperation | undefined = this.routeOperation(context);
		// One decision: the database scope and the handler's actor are both derived from it.
		const resolved: ResolvedRequestActor = this.actors.resolve(request);
		this.requestContext.bindActor(resolved.actor);
		const rls: RlsContext =
			routeOperation === undefined
				? rlsContextForPrincipal(resolved.decision)
				: systemRlsContext(routeOperation, principalUserId(resolved.decision), scopeTenantId(resolved.decision));
		if (rls.systemOperation !== null) {
			// The request's audit entry names every RLS bypass the request ran under.
			this.requestContext.recordSystemOperation(rls.systemOperation);
		}
		return rls;
	}

	/**
	 * The one operation the route names: `@PlatformOperation` (admin console) or `@PublicOperation` (public flow),
	 * never both.
	 *
	 * **Design:** SRP — reads the route's declaration; refuses an ambiguous one.
	 */
	private routeOperation(context: ExecutionContext): SystemOperation | undefined {
		const targets = [context.getHandler(), context.getClass()];
		const platform: SystemOperation | undefined = this.reflector.getAllAndOverride<SystemOperation | undefined>(PLATFORM_OPERATION_KEY, targets);
		const publicFlow: SystemOperation | undefined = this.reflector.getAllAndOverride<SystemOperation | undefined>(PUBLIC_OPERATION_KEY, targets);
		if (platform !== undefined && publicFlow !== undefined) {
			throw new ConflictingRouteOperationError(platform, publicFlow);
		}
		return platform ?? publicFlow;
	}
}

/**
 * Narrows the RLS AsyncLocalStorage scope for the rest of the interceptor chain and the controller: `@kit/database`'s
 * `RlsScopeInterceptor` over the API's RLS storage and {@link ApiRequestRlsScope}. Register this APP_INTERCEPTOR first
 * so it is outermost. This is where the request-scoped context feeds the separate, transaction-scoped RLS store.
 *
 * **How to use:** registered once as the first `APP_INTERCEPTOR`; tests construct it with the same three services.
 * **Where to use:** `AppModule` only.
 * **Design:** Inheritance — a thin Nest-injectable subclass that only wires the API's storage and scope into the kit
 * interceptor (DIP). It restates `implements NestInterceptor` (true through its base class) so tools that recognise
 * interceptors by that clause — the Nest lint plugin's "provided injectable" check — see it as one.
 */
@Injectable()
export class RlsInterceptor extends RlsScopeInterceptor<RlsContext> implements NestInterceptor {
	/**
	 * Wires the kit interceptor to the API's RLS storage and request scope.
	 *
	 * **How to use:** Nest injects the three services; a test passes its own.
	 * **Where to use:** `APP_INTERCEPTOR` and interceptor tests.
	 * **Design:** Adapter — Nest's DI on one side, the kit's two ports on the other.
	 */
	public constructor(reflector: Reflector, requestContext: RequestContextService, actors: ActorContextFactory) {
		super(rlsStorage, new ApiRequestRlsScope(reflector, requestContext, actors));
	}
}
