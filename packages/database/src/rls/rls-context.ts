import { AsyncLocalStorage } from "node:async_hooks";

import { MissingTenantContextError } from "./missing-tenant-context.error";

/**
 * What the RLS context needs from the product's allowlist of RLS-bypassing system operations: the role every
 * non-system session runs as, how a name is re-validated (callers can reach a context with a configured string),
 * and the role each operation runs as. The product's registry stays its own (ADR 012); the kit only reads it.
 */
export interface SystemOperationRegistry<TOperation extends string, TRole extends string> {
	/** The role every non-system (user, API key, anonymous) database session runs as. */
	readonly defaultRole: TRole;
	/** The operation, re-validated; throws when `name` is not allowlisted. */
	parse(name: string): TOperation;
	/** The PostgreSQL role an allowlisted operation runs as (`SET ROLE`). */
	roleOf(operation: TOperation): TRole;
}

/** Fields every RLS scope carries; the variants below pin them per kind. */
interface RlsContextBase<TRole extends string> {
	/** PostgreSQL role the checkout switches to (`SET ROLE`): the operation's role, or the default role. */
	readonly role: TRole;
	/** Server-verified tenant the scope is bound to; `null` = none bound (never a placeholder id). */
	readonly tenantId: string | null;
}

/** An authenticated user (or a refresh-token subject): no bypass. */
export interface UserRlsContext<TRole extends string = string> extends RlsContextBase<TRole> {
	readonly kind: "user";
	readonly userId: string;
	readonly bypass: false;
	/** Tenant-scoped pool access without a bound tenant fails closed. */
	readonly requireExplicitContext: boolean;
	readonly systemOperation: null;
}

/** An allowlisted system operation: bypass, named, with the acting user when there is one. */
export interface SystemRlsContext<TOperation extends string = string, TRole extends string = string> extends RlsContextBase<TRole> {
	readonly kind: "system";
	/** The user the operation runs on behalf of; `null` for background work with no human actor. */
	readonly userId: string | null;
	readonly bypass: true;
	readonly requireExplicitContext: false;
	readonly systemOperation: TOperation;
}

/**
 * A verified API key (a till, an integration): a machine principal, no user, no bypass. The product's API-key
 * policies let it reach only its own tenant's rows, and, for a location-scoped key, only that location's rows.
 */
export interface ApiKeyRlsContext<TRole extends string = string> extends RlsContextBase<TRole> {
	readonly kind: "api_key";
	readonly tenantId: string;
	readonly apiKeyId: string;
	/** The location the key is limited to; `null` for a tenant-wide key. */
	readonly apiKeyLocationId: string | null;
	readonly userId: null;
	readonly bypass: false;
	readonly requireExplicitContext: false;
	readonly systemOperation: null;
}

/** No principal: no user, no bypass — only rows RLS exposes publicly. */
export interface AnonymousRlsContext<TRole extends string = string> extends RlsContextBase<TRole> {
	readonly kind: "anonymous";
	readonly userId: null;
	readonly bypass: false;
	readonly requireExplicitContext: false;
	readonly systemOperation: null;
}

/**
 * Per-request / per-job RLS context for the pool checkout path — a discriminated union, so "no user" and "no
 * tenant" are `null`, never an empty-string sentinel. Authoritative isolation is enforced inside the tenant
 * transaction, which sets the same variables transaction-locally.
 */
export type RlsContext<TOperation extends string = string, TRole extends string = string> =
	| UserRlsContext<TRole>
	| SystemRlsContext<TOperation, TRole>
	| ApiKeyRlsContext<TRole>
	| AnonymousRlsContext<TRole>;

/** The RLS context bound to one product's system-operation registry (see {@link defineRlsContext}). */
export interface RlsContextModel<TOperation extends string, TRole extends string> {
	/** The scope in force for the current async call chain. */
	readonly storage: AsyncLocalStorage<RlsContext<TOperation, TRole>>;
	/** A non-bypass context for an authenticated user — the default role, no system operation. */
	user(userId: string, tenantId: string | null, requireExplicitContext: boolean): UserRlsContext<TRole>;
	/** A verified API key acting for its tenant (and location, when location-scoped). */
	apiKey(apiKeyId: string, tenantId: string, apiKeyLocationId: string | null): ApiKeyRlsContext<TRole>;
	/** A context with no principal at all. */
	anonymous(tenantId: string | null): AnonymousRlsContext<TRole>;
	/** The bypass context for an allowlisted operation, re-validated, carrying the operation's role. */
	system(operation: TOperation, actorUserId?: string | null, tenantId?: string | null): SystemRlsContext<TOperation, TRole>;
	/** The scope in force; fails closed with {@link MissingTenantContextError} when none was opened. */
	current(): RlsContext<TOperation, TRole>;
	/** The scope in force, or an anonymous non-bypass one: a query outside any scope sees only public rows. */
	currentOrUnscoped(): RlsContext<TOperation, TRole>;
	/** Runs background work under an allowlisted system operation: the only way non-request code bypasses RLS on the pool. */
	runWithSystem<TResult>(operation: TOperation, handler: () => TResult): TResult;
}

/**
 * The RLS context for a product whose RLS-bypassing operations are `registry`. Call it once and export the bound model.
 *
 * **How to use:** `export const rls = defineRlsContext(SYSTEM_OPERATIONS); rls.runWithSystem("outbox.relay", () => …)`.
 * **Where to use:** once per product, in its persistence layer.
 * **Design:** Factory binding an `AsyncLocalStorage` to the product's operation registry (Dependency Inversion);
 * fails closed (`current()` throws outside a scope).
 */
export function defineRlsContext<TOperation extends string, TRole extends string>(registry: SystemOperationRegistry<TOperation, TRole>): RlsContextModel<TOperation, TRole> {
	const storage = new AsyncLocalStorage<RlsContext<TOperation, TRole>>();
	const anonymous = (tenantId: string | null): AnonymousRlsContext<TRole> => ({
		kind: "anonymous",
		userId: null,
		bypass: false,
		tenantId,
		requireExplicitContext: false,
		systemOperation: null,
		role: registry.defaultRole,
	});
	const unscoped: AnonymousRlsContext<TRole> = anonymous(null);
	const system = (operation: TOperation, actorUserId: string | null = null, tenantId: string | null = null): SystemRlsContext<TOperation, TRole> => {
		const allowlisted: TOperation = registry.parse(operation);
		return { kind: "system", userId: actorUserId, bypass: true, tenantId, requireExplicitContext: false, systemOperation: allowlisted, role: registry.roleOf(allowlisted) };
	};
	return {
		storage,
		user(userId: string, tenantId: string | null, requireExplicitContext: boolean): UserRlsContext<TRole> {
			return { kind: "user", userId, bypass: false, tenantId, requireExplicitContext, systemOperation: null, role: registry.defaultRole };
		},
		apiKey(apiKeyId: string, tenantId: string, apiKeyLocationId: string | null): ApiKeyRlsContext<TRole> {
			return {
				kind: "api_key",
				apiKeyId,
				tenantId,
				apiKeyLocationId,
				userId: null,
				bypass: false,
				requireExplicitContext: false,
				systemOperation: null,
				role: registry.defaultRole,
			};
		},
		anonymous,
		system,
		current(): RlsContext<TOperation, TRole> {
			const store = storage.getStore();
			if (store === undefined) {
				throw new MissingTenantContextError();
			}
			return store;
		},
		currentOrUnscoped(): RlsContext<TOperation, TRole> {
			return storage.getStore() ?? unscoped;
		},
		runWithSystem<TResult>(operation: TOperation, handler: () => TResult): TResult {
			return storage.run(system(operation), handler);
		},
	};
}

/**
 * The session variables the RLS policies read (`app.current_user_id`, `app.current_tenant_id`, …). SQL has no
 * "absent" for a GUC, so a missing user / tenant is encoded as `''` here — a database-encoding detail, not a
 * domain value.
 */
export interface RlsSessionVariables<TRole extends string = string> {
	readonly role: TRole;
	readonly currentUserId: string;
	readonly currentTenantId: string;
	readonly rlsBypass: "true" | "false";
	readonly systemOperation: string;
	readonly currentApiKeyId: string;
	readonly currentApiKeyLocationId: string;
}

const UNSET_SESSION_VARIABLE = "";

/**
 * The session variables for `context`, ready to `set_config`.
 *
 * **How to use:** `const variables = rlsSessionVariables(rls.current())` then `set_config(…, true)` each.
 * **Where to use:** the tenant transaction runner.
 * **Design:** pure mapping (domain context → GUC encoding, `''` for absent).
 */
export function rlsSessionVariables<TOperation extends string, TRole extends string>(context: RlsContext<TOperation, TRole>): RlsSessionVariables<TRole> {
	return {
		role: context.role,
		currentUserId: context.userId ?? UNSET_SESSION_VARIABLE,
		currentTenantId: context.tenantId ?? UNSET_SESSION_VARIABLE,
		rlsBypass: context.bypass ? "true" : "false",
		systemOperation: context.systemOperation ?? UNSET_SESSION_VARIABLE,
		currentApiKeyId: context.kind === "api_key" ? context.apiKeyId : UNSET_SESSION_VARIABLE,
		currentApiKeyLocationId: context.kind === "api_key" ? (context.apiKeyLocationId ?? UNSET_SESSION_VARIABLE) : UNSET_SESSION_VARIABLE,
	};
}
