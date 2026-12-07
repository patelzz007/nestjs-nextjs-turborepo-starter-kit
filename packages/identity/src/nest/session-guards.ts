import { ForbiddenException, type CanActivate, type ExecutionContext } from "@nestjs/common";

import type { RouteAllowlist } from "../route-allowlist";

/**
 * What the restricted-session guard needs from the product.
 *
 * **Design:** Ports (DIP).
 */
export interface RestrictedSessionPorts<TRequest extends object> {
	/** The route is public, or explicitly open to restricted sessions. */
	isExempt(context: ExecutionContext): boolean;
	/** Why the request's session is restricted (shown to the caller), or null when it is a full session. */
	restrictionOf(request: TRequest): string | null;
	/** The request's HTTP method and dispatched route template (never the raw URL). */
	routeOf(request: TRequest): { readonly method: string; readonly template: string | undefined };
}

/**
 * Keeps a restricted session (an account that must still verify its email or enrol MFA) on the routes it needs to
 * finish that: everything else is 403 `RESTRICTED_SESSION`, with the reason.
 *
 * **How to use:** subclass it (restating `implements CanActivate`) with the product's allowlist and ports.
 * **Where to use:** the global guard order, after authentication.
 * **Design:** Template method; the allowlist is a value object (`RouteAllowlist`, SRP), the session reading a port
 * (DIP).
 */
export abstract class RestrictedSessionGuard<TRequest extends object> implements CanActivate {
	/**
	 * Binds the guard to the allowlist and the product's ports.
	 *
	 * **How to use:** `super(allowlist, ports)`.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** DIP.
	 */
	protected constructor(
		private readonly _allowlist: RouteAllowlist,
		private readonly _ports: RestrictedSessionPorts<TRequest>,
	) {}

	/**
	 * Lets a full session, an exempt route or an allowlisted route through; refuses the rest.
	 *
	 * **How to use:** called by Nest.
	 * **Where to use:** Nest's guard pipeline.
	 * **Design:** Template method.
	 */
	public canActivate(context: ExecutionContext): boolean {
		if (this._ports.isExempt(context)) {
			return true;
		}
		const request = context.switchToHttp().getRequest<TRequest>();
		const restriction = this._ports.restrictionOf(request);
		if (restriction === null) {
			return true;
		}
		const { method, template } = this._ports.routeOf(request);
		if (this._allowlist.allows(method, template)) {
			return true;
		}
		throw new ForbiddenException({ message: restriction, error: "RESTRICTED_SESSION" });
	}
}

/**
 * What the verified-email guard needs from the product.
 *
 * **Design:** Port (DIP).
 */
export interface VerifiedEmailPorts<TRequest extends object> {
	/** Whether the request is authenticated at all. */
	isAuthenticated(request: TRequest): boolean;
	/** Whether the authenticated account's email is verified. */
	isEmailVerified(request: TRequest): boolean;
}

/**
 * Refuses an unauthenticated request (403 `UNAUTHENTICATED`) and an account whose email is not verified (403
 * `EMAIL_NOT_VERIFIED`).
 *
 * **How to use:** subclass it (restating `implements CanActivate`) and apply it to the mutations that need it.
 * **Where to use:** sensitive mutations (impersonation, account unlock).
 * **Design:** Template method over a port (DIP).
 */
export abstract class VerifiedEmailGuard<TRequest extends object> implements CanActivate {
	/**
	 * Binds the guard to the product's port.
	 *
	 * **How to use:** `super(ports)`.
	 * **Where to use:** concrete guard subclasses.
	 * **Design:** DIP.
	 */
	protected constructor(private readonly _ports: VerifiedEmailPorts<TRequest>) {}

	/**
	 * Lets a verified account through.
	 *
	 * **How to use:** called by Nest.
	 * **Where to use:** Nest's guard pipeline.
	 * **Design:** Template method.
	 */
	public canActivate(context: ExecutionContext): boolean {
		const request = context.switchToHttp().getRequest<TRequest>();
		if (!this._ports.isAuthenticated(request)) {
			throw new ForbiddenException({ message: "User not authenticated", error: "UNAUTHENTICATED" });
		}
		if (!this._ports.isEmailVerified(request)) {
			throw new ForbiddenException({
				message: "Email verification required. Please verify your email address before accessing this resource.",
				error: "EMAIL_NOT_VERIFIED",
			});
		}
		return true;
	}
}
