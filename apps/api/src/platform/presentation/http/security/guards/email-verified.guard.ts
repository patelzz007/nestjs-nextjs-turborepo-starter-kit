import { Injectable, type CanActivate } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

import { VerifiedEmailGuard } from "@kit/identity/nest";

/**
 * Guard that enforces email verification on protected routes.
 *
 * Apply via `@EmailVerified()` on mutations that must not run for unverified accounts
 * (impersonation, account unlock). `isEmailVerified` is set on the access-token payload by `TokenService`.
 *
 * **How to use:** `@EmailVerified()` on a handler.
 * **Where to use:** sensitive mutations.
 * **Design:** Inheritance — `@kit/identity`'s `VerifiedEmailGuard` reading this product's token payload; restates
 * `implements CanActivate` so the Nest lint plugin recognises the guard.
 */
@Injectable()
export class EmailVerifiedGuard extends VerifiedEmailGuard<FastifyRequest> implements CanActivate {
	/**
	 * Reads the access-token payload Nest's auth guard attached.
	 *
	 * **How to use:** Nest constructs it.
	 * **Where to use:** the `@EmailVerified()` decorator.
	 * **Design:** Adapter — the payload's `isEmailVerified` claim as the kit's port.
	 */
	public constructor() {
		super({
			isAuthenticated: (request: FastifyRequest): boolean => request.user !== undefined,
			isEmailVerified: (request: FastifyRequest): boolean => request.user !== undefined && "isEmailVerified" in request.user && request.user.isEmailVerified,
		});
	}
}
