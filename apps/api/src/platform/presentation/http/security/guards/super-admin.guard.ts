import { CanActivate, type ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

import { isAuthenticatedUser } from "../../../../../types/authenticated-user";

/**
 * Guard that restricts access to users with `isSuperAdmin === true` only.
 *
 * This guard should be used AFTER AuthGuard (which attaches the JWT payload).
 * The `@SuperAdminOnly()` decorator combines both guards automatically.
 */
@Injectable()
export class SuperAdminGuard implements CanActivate {
	public canActivate(context: ExecutionContext): boolean {
		const { user } = context.switchToHttp().getRequest<FastifyRequest>();

		// No token, a refresh token, or a signed-in user who is not a SuperAdmin: one refusal.
		if (isAuthenticatedUser(user) && user.isSuperAdmin) {
			return true;
		}

		throw new ForbiddenException({
			message: "Super admin privileges required",
			error: "SUPER_ADMIN_REQUIRED",
		});
	}
}
