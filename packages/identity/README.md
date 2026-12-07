# `@kit/identity`

Who is calling, and how they proved it. The mechanisms every product's HTTP edge needs:

- **Credential readers:** the first header value, the Bearer token (a blank one counts as none), explicit credentials and the request origin.
- **Client types:** one `ClientTypeResolver` decides the type (header, then query, then fallback), so every guard agrees.
- **The request principal:** API key → user → refresh-token subject → anonymous, with the verified tenant.
- **Tracked security flows:** `FlowTracking` records success or failure, duration, the user acted on and the stable error code.
- **Route allowlists, client info and device labels.**
- **Abstract NestJS guards** (`./nest`):
  - access token, with optional auth and the 401 / 503 split;
  - refresh token, strict and optional;
  - restricted session;
  - verified email;
  - mutation intent (CSRF).

|                         |                                                                       |
| ----------------------- | --------------------------------------------------------------------- |
| **Runtime**             | Node (`node:async_hooks`); NestJS 12 for `./nest` (optional peer)     |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)          |
| **Dependencies**        | `@kit/core`, `reflect-metadata`; peers `zod`, `@nestjs/common` (opt.) |
| **Forbidden consumers** | Browser bundles and mobile apps                                       |

## Public exports

| Entry | What it gives |
| --- | --- |
| `@kit/identity` | `firstHeaderValue`, `readBearerToken`, `carriesExplicitCredential`, `requestOrigin`, `ClientTypeResolver`, `resolveRequestPrincipal` / `principalUserId` / `scopeTenantId` with `PrincipalModel`, `FlowTracking` / `FlowTrackingError`, `RouteAllowlist`, `clientInfoOf`, `deviceLabel` |
| `@kit/identity/nest` | `AccessTokenGuard`, `RefreshTokenGuard`, `OptionalRefreshTokenGuard`, `RestrictedSessionGuard`, `VerifiedEmailGuard`, `MutationIntentGuard` and their `…Ports` |

## Plugging in

Each guard is abstract. The product subclasses it, restating `implements CanActivate` so the Nest lint plugin recognises it. It injects its own collaborators and passes them to `super` as ports:

| Guard | Ports |
| --- | --- |
| `AccessTokenGuard` | `isPublic`, `isOptional`, `authenticatedOtherwise` (API key), `presentedToken`, `verify`, `assertNotRevoked`, `bind` |
| `RefreshTokenGuard` / `OptionalRefreshTokenGuard` | `presentedRefreshToken` (per client type; throws for a wrong source), `verify`, `bind` |
| `RestrictedSessionGuard` | a `RouteAllowlist`; `isExempt`, `restrictionOf` (the reason, or null), `routeOf` (method + dispatched template) |
| `VerifiedEmailGuard` | `isAuthenticated`, `isEmailVerified` |
| `MutationIntentGuard` | `isSkipped`, `usesAmbientCredentials`, `allowedOrigins`, `intentHeader` / `intentValue`, `apiKeyHeader` |

## What stays in the product

The token service and its claims, cookie names and transports, the session-device parsing, the request context, the RLS scope and actor built from the principal, the restricted-route list, the auth-flow event schema and the guard order.

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Every declaration is documented under `workspace/require-design-doc`.
