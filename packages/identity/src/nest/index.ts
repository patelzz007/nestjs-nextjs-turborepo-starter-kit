// @kit/identity/nest — the abstract NestJS guards every product subclasses: access token (with optional auth and the
// 401 / 503 split), refresh token (strict and optional), restricted session, verified email and mutation intent.
// NestJS is an optional peer: only this entry needs it.

export { AccessTokenGuard, type AccessTokenGuardPorts, type PresentedAccessToken } from "./access-token.guard";
export { MutationIntentGuard, type MutationIntentPorts, type MutationIntentRequest } from "./mutation-intent.guard";
export { OptionalRefreshTokenGuard, RefreshTokenGuard, type RefreshTokenGuardPorts } from "./refresh-token.guard";
export { RestrictedSessionGuard, VerifiedEmailGuard, type RestrictedSessionPorts, type VerifiedEmailPorts } from "./session-guards";
