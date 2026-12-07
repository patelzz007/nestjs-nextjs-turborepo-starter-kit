import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";

import { routeTemplateOf } from "@kit/http";
import { RouteAllowlist, type RouteSuffixRule } from "@kit/identity";
import { RestrictedSessionGuard as KitRestrictedSessionGuard } from "@kit/identity/nest";

import { IS_PUBLIC_KEY } from "../decorators/public.decorator";

/** Metadata key for routes that explicitly require a full (non-restricted) session. */
export const REQUIRES_FULL_SESSION_KEY = "requiresFullSession";

/** Metadata key for routes that remain accessible on a restricted enrollment session. */
export const ALLOW_RESTRICTED_SESSION_KEY = "allowRestrictedSession";

/**
 * Routes accessible while `sessionScope === "restricted"`.
 * Matched against the route TEMPLATE Fastify dispatched to (never the raw `request.url`, whose query or
 * `#` fragment the caller controls), by suffix so versioned prefixes (`/api/v1/...`) are handled.
 */
const RESTRICTED_SESSION_ALLOWLIST: readonly RouteSuffixRule[] = [
	{ method: "GET", pathSuffix: "/auth/me" },
	{ method: "GET", pathSuffix: "/auth/permissions" },
	{ method: "GET", pathSuffix: "/session" },
	{ method: "POST", pathSuffix: "/auth/logout" },
	{ method: "POST", pathSuffix: "/auth/logout-all" },
	{ method: "POST", pathSuffix: "/auth/2fa/setup" },
	{ method: "GET", pathSuffix: "/auth/2fa/backup-codes/remaining" },
	{ method: "POST", pathSuffix: "/auth/2fa/enable" },
	{ method: "POST", pathSuffix: "/auth/resend-verification" },
	{ method: "POST", pathSuffix: "/auth/verify-email" },
	{ method: "GET", pathSuffix: "/merchant/me" },
	{ method: "GET", pathSuffix: "/tenants/memberships" },
	{ method: "GET", pathSuffix: "/merchant/kyb" },
	{ method: "PATCH", pathSuffix: "/merchant/kyb" },
	{ method: "POST", pathSuffix: "/files/upload-url" },
	{ method: "POST", pathSuffix: "/auth/mfa/recovery" },
	{ method: "GET", pathSuffix: "/auth/mfa/recovery/status" },
];

/** A file id route (`GET /files/:fileId`): its template ends in one named parameter. */
const FILE_BY_ID_TEMPLATE = /\/files\/:[A-Za-z]+$/u;

/**
 * The KYB document download and the file routes an enrollment needs (finishing an upload, reading one back).
 *
 * **Design:** Predicate for the routes the suffix rules can't express (OCP: the allowlist takes it as data).
 */
function isEnrollmentFileRoute(method: string, path: string): boolean {
	if (method === "GET" && path.includes("/merchant/kyb/documents/") && path.endsWith("/download")) {
		return true;
	}
	if (!path.includes("/files/")) {
		return false;
	}
	if (method === "POST") {
		return path.endsWith("/complete") || path.endsWith("/local-upload");
	}
	return method === "GET" && (path.endsWith("/download-url") || FILE_BY_ID_TEMPLATE.test(path));
}

const RESTRICTED_ROUTES: RouteAllowlist = new RouteAllowlist(RESTRICTED_SESSION_ALLOWLIST, [isEnrollmentFileRoute]);

/**
 * Blocks restricted enrollment sessions from privileged routes.
 *
 * Restricted tokens may only reach the built-in allowlist (logout, profile,
 * email verification, MFA enrollment). Apply `@RequiresFullSession()` on
 * handlers that must reject restricted tokens even when not on the allowlist.
 *
 * **How to use:** listed in the guard order; `@AllowRestrictedSession()` opens a route.
 * **Where to use:** the API's global guards.
 * **Design:** Inheritance — `@kit/identity`'s `RestrictedSessionGuard` with this product's allowlist and token
 * payload; restates `implements CanActivate` for the Nest lint plugin.
 */
@Injectable()
export class RestrictedSessionGuard extends KitRestrictedSessionGuard<FastifyRequest> implements CanActivate {
	/**
	 * Binds the kit guard to the reflector.
	 *
	 * **How to use:** Nest injects it; tests pass a stand-in.
	 * **Where to use:** the guard order and guard tests.
	 * **Design:** Adapter — route metadata and the access-token payload as the kit's ports.
	 */
	public constructor(@Inject(Reflector) reflector: Pick<Reflector, "getAllAndOverride">) {
		super(RESTRICTED_ROUTES, {
			isExempt: (context: ExecutionContext): boolean =>
				reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()]) ||
				reflector.getAllAndOverride<boolean>(ALLOW_RESTRICTED_SESSION_KEY, [context.getHandler(), context.getClass()]),
			restrictionOf: (request: FastifyRequest): string | null => {
				const user = request.user;
				if (user === undefined || !("sessionScope" in user) || !("hasAdminAccess" in user) || user.sessionScope !== "restricted") {
					return null;
				}
				return user.isEmailVerified
					? "Set up two-factor authentication to access this resource."
					: "Verify your email address and set up two-factor authentication to access this resource.";
			},
			routeOf: (request: FastifyRequest): { readonly method: string; readonly template: string | undefined } => ({
				method: request.method,
				template: routeTemplateOf(request),
			}),
		});
	}
}
