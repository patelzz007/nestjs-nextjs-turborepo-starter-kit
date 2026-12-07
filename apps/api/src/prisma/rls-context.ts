import type { AsyncLocalStorage } from "node:async_hooks";

import {
	defineRlsContext,
	rlsSessionVariables as kitRlsSessionVariables,
	type AnonymousRlsContext as KitAnonymousRlsContext,
	type ApiKeyRlsContext as KitApiKeyRlsContext,
	type RlsContext as KitRlsContext,
	type RlsContextModel,
	type RlsSessionVariables as KitRlsSessionVariables,
	type SystemRlsContext as KitSystemRlsContext,
	type UserRlsContext as KitUserRlsContext,
} from "@kit/database";
import { DEFAULT_DATABASE_ROLE, parseSystemOperation, systemOperationDefinition, type DatabaseRole, type SystemOperation } from "./system-operation.registry";

// The kit's RLS context bound to this product's allowlist (system-operation.registry.ts, ADR 012). Every caller
// imports the RLS vocabulary from here, so a context can only name an allowlisted operation and its declared role.

/** The bound model itself, for the tenant transaction runner (the functions below are its everyday names). */
export const RLS_MODEL: RlsContextModel<SystemOperation, DatabaseRole> = defineRlsContext({
	defaultRole: DEFAULT_DATABASE_ROLE,
	parse: parseSystemOperation,
	roleOf: (operation: SystemOperation): DatabaseRole => systemOperationDefinition(operation).role,
});

export type UserRlsContext = KitUserRlsContext<DatabaseRole>;
export type SystemRlsContext = KitSystemRlsContext<SystemOperation, DatabaseRole>;
export type ApiKeyRlsContext = KitApiKeyRlsContext<DatabaseRole>;
export type AnonymousRlsContext = KitAnonymousRlsContext<DatabaseRole>;
export type RlsContext = KitRlsContext<SystemOperation, DatabaseRole>;
export type RlsSessionVariables = KitRlsSessionVariables<DatabaseRole>;

export const rlsStorage: AsyncLocalStorage<RlsContext> = RLS_MODEL.storage;

/** A non-bypass context for an authenticated user — the default role, no system operation. */
export function userRlsContext(userId: string, tenantId: string | null, requireExplicitContext: boolean): UserRlsContext {
	return RLS_MODEL.user(userId, tenantId, requireExplicitContext);
}

/** A verified merchant API key acting for its tenant (and store, when store-scoped). */
export function apiKeyRlsContext(apiKeyId: string, tenantId: string, apiKeyLocationId: string | null): ApiKeyRlsContext {
	return RLS_MODEL.apiKey(apiKeyId, tenantId, apiKeyLocationId);
}

/** A context with no principal at all. */
export function anonymousRlsContext(tenantId: string | null): AnonymousRlsContext {
	return RLS_MODEL.anonymous(tenantId);
}

/** Fail closed — callers must use tenant transactions or allowlisted system operations. */
export function currentRlsContext(): RlsContext {
	return RLS_MODEL.current();
}

/** Pool checkout context: the scope in force, or an anonymous non-bypass session that sees only public rows. */
export function currentRlsContextOrUnscoped(): RlsContext {
	return RLS_MODEL.currentOrUnscoped();
}

/** The bypass context for an allowlisted system operation, re-validated, carrying the operation's role. */
export function systemRlsContext(operation: SystemOperation, actorUserId: string | null = null, tenantId: string | null = null): SystemRlsContext {
	return RLS_MODEL.system(operation, actorUserId, tenantId);
}

/** The session variables the RLS policies read (prisma/security/table-policies.ts). */
export function rlsSessionVariables(context: RlsContext): RlsSessionVariables {
	return kitRlsSessionVariables(context);
}

/** Run background work (queue jobs, cron maintenance) under an explicit, allowlisted system operation. */
export function runWithSystemRlsContext<TResult>(operation: SystemOperation, handler: () => TResult): TResult {
	return RLS_MODEL.runWithSystem(operation, handler);
}
