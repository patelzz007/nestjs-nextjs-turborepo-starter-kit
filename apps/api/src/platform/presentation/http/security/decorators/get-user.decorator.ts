import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { FastifyRequest } from "fastify";

import type { AccessTokenPayload, RefreshTokenPayload } from "@workspace/shared";

/** A field both signed token kinds carry (`sub`, `email`, `iat`, `exp`), so it reads the same whichever authenticated the request. */
export type SharedTokenField = Extract<keyof AccessTokenPayload, keyof RefreshTokenPayload>;

/** The value of a {@link SharedTokenField} on either token kind. */
type SharedTokenFieldValue = (AccessTokenPayload | RefreshTokenPayload)[SharedTokenField];

/**
 * Custom parameter decorator that extracts the authenticated user's token payload from `request.user`, or one field
 * every token kind carries.
 *
 * Usage:
 * ```typescript
 * // Get the full user payload
 * @GetUser() user: AccessTokenPayload
 *
 * // Get a field every token carries
 * @GetUser("sub") userId: string
 * ```
 */
export const GetUser = createParamDecorator((field: SharedTokenField | undefined, ctx: ExecutionContext): AccessTokenPayload | RefreshTokenPayload | SharedTokenFieldValue => {
	const { user } = ctx.switchToHttp().getRequest<FastifyRequest>();
	return field === undefined || user === undefined ? user : user[field];
});
