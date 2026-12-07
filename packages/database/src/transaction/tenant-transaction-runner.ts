import { z } from "zod";

import { MissingTenantContextError } from "../rls/missing-tenant-context.error";
import { rlsSessionVariables, type RlsContext, type RlsContextModel, type RlsSessionVariables, type SystemOperationRegistry } from "../rls/rls-context";

/**
 * The one statement a transaction needs from its client: a tagged-template raw statement with bind parameters.
 * Prisma's interactive-transaction client has it (`$executeRaw`), so the product passes its own client unchanged.
 */
export interface SessionStatementClient {
	$executeRaw(query: TemplateStringsArray, ...values: string[]): PromiseLike<number>;
}

/** The database a transaction runs on: connect on demand, then one interactive transaction (Prisma's client is one). */
export interface TransactionDatabase<TTransaction> {
	ensureConnected(): Promise<void>;
	$transaction<TResult>(work: (tx: TTransaction) => Promise<TResult>): Promise<TResult>;
}

/** How loudly a system operation's use is logged: `call` at info, `routine` (a poller on a short timer) at debug. */
export const SystemOperationAuditLevelSchema = z.enum(["call", "routine"]);
export type SystemOperationAuditLevel = z.output<typeof SystemOperationAuditLevelSchema>;

/** What the runner reads from the product's allowlist: the RLS context's needs, plus each operation's audit level. */
export interface SystemOperationCatalogue<TOperation extends string, TRole extends string> extends SystemOperationRegistry<TOperation, TRole> {
	auditLevelOf(operation: TOperation): SystemOperationAuditLevel;
}

/** Structured audit line written for every system-operation transaction. */
export interface SystemOperationAuditEntry<TOperation extends string = string, TRole extends string = string> {
	readonly event: "rls.system_operation";
	readonly operation: TOperation;
	readonly role: TRole;
	readonly reason: string;
	readonly actorUserId: string | null;
	readonly correlationId: string;
}

/** Where the audit line goes (the product's logger). */
export interface SystemOperationAuditLogger<TOperation extends string, TRole extends string> {
	log(entry: SystemOperationAuditEntry<TOperation, TRole>): void;
	debug(entry: SystemOperationAuditEntry<TOperation, TRole>): void;
}

/** The current request's record of the system operations it ran (one audit line per operation per request). */
export interface RequestSystemOperations<TOperation extends string> {
	/** Whether this request already recorded `operation`; false outside a request. */
	isRecorded(operation: TOperation): boolean;
	/** Adds `operation` to the request's audit entry; does nothing outside a request. */
	record(operation: TOperation): void;
}

/** Tenant database session context — set transaction-locally in PostgreSQL (an encryption session's purpose). */
export interface TenantDatabaseContext {
	readonly userId: string;
	readonly tenantId: string;
	readonly purpose: string;
}

/**
 * An allowlisted system operation bypassing tenant scope. There is deliberately no correlation id here: the
 * runner takes it from the product's correlation source, so a caller can never stamp a made-up id on the audit trail.
 */
export interface SystemDatabaseContext<TOperation extends string = string> {
	readonly operation: TOperation;
	readonly reason: string;
	readonly actorUserId: string | null;
}

/**
 * What one transaction must stamp on the Postgres session. `reason` is the system-operation audit line; it is null
 * for user, API-key and anonymous scopes, which do not bypass RLS and do not write that line.
 */
export interface RlsTransactionScope<TOperation extends string = string, TRole extends string = string> {
	readonly context: RlsContext<TOperation, TRole>;
	readonly reason: string | null;
}

/** Every transaction-local setting a transaction stamps. Each path sets all of them, so none is inherited. */
export interface TransactionSessionVariables<TRole extends string = string> extends RlsSessionVariables<TRole> {
	readonly actorPurpose: string;
	readonly correlationId: string;
}

/** Everything a {@link TenantTransactionRunner} reads and writes. */
export interface TenantTransactionRunnerDependencies<TTransaction extends SessionStatementClient, TOperation extends string, TRole extends string> {
	readonly database: TransactionDatabase<TTransaction>;
	readonly rls: RlsContextModel<TOperation, TRole>;
	readonly catalogue: SystemOperationCatalogue<TOperation, TRole>;
	/** The current request's correlation id, else the enclosing work's, else a fresh one. */
	readonly correlationId: () => string;
	readonly requestOperations: RequestSystemOperations<TOperation>;
	readonly logger: SystemOperationAuditLogger<TOperation, TRole>;
}

/** SQL has no "absent" for a custom setting: an unset value is the empty string. */
const UNSET_SESSION_VALUE = "";

/**
 * Stamps every session variable in ONE statement (one round-trip). The select list is evaluated left to right, so
 * the role switches first. All values are bind parameters; every setting is transaction-local (`is_local = true`).
 *
 * **How to use:** `await applySessionVariables(tx, { role, currentUserId, …, correlationId })` as a transaction's first statement.
 * **Where to use:** inside a `$transaction` callback, before any query that RLS policies must see.
 * **Design:** one parameterized statement (no SQL injection, one round-trip); depends only on the `SessionStatementClient` port (Dependency Inversion).
 */
export async function applySessionVariables(tx: SessionStatementClient, session: TransactionSessionVariables): Promise<void> {
	await tx.$executeRaw`SELECT
		set_config('role', ${session.role}, true),
		set_config('app.current_user_id', ${session.currentUserId}, true),
		set_config('app.current_tenant_id', ${session.currentTenantId}, true),
		set_config('app.rls_bypass', ${session.rlsBypass}, true),
		set_config('app.system_operation', ${session.systemOperation}, true),
		set_config('app.current_api_key_id', ${session.currentApiKeyId}, true),
		set_config('app.current_api_key_location_id', ${session.currentApiKeyLocationId}, true),
		set_config('app.actor_purpose', ${session.actorPurpose}, true),
		set_config('app.correlation_id', ${session.correlationId}, true)`;
}

/**
 * A user scope that requires an explicit tenant but has none fails closed, exactly like the pool checkout.
 *
 * **Design:** guard clause (fail closed before any connection is used).
 */
function assertExplicitContext<TOperation extends string, TRole extends string>(context: RlsContext<TOperation, TRole>): void {
	if (context.kind === "user" && context.requireExplicitContext && context.tenantId === null) {
		throw new MissingTenantContextError("This user's database access requires a tenant context, and none is bound.");
	}
}

/**
 * The audit reason of a system transaction; an absent or empty one is refused.
 *
 * **Design:** guard clause (every RLS bypass carries an audit reason).
 */
function requireSystemReason(reason: string | null): string {
	if (reason === null || reason.length === 0) {
		throw new Error("A system RLS transaction requires an audit reason.");
	}
	return reason;
}

/**
 * Every database transaction under row-level security: a tenant user's (with an encryption purpose), any actor's
 * RLS scope, the session already bound to the call, or an allowlisted system operation (its role, the bypass and
 * the operation name, all transaction-local, and audited). Framework-free: the product subclasses it to inject its
 * database client, request context and logger.
 *
 * **How to use:** `class AppTransactions extends TenantTransactionRunner<Tx, Op, Role> { constructor(db, rls, …) { super({ database: db, rls, … }) } }`,
 * then `await transactions.withTenantTransaction({ userId, tenantId, purpose }, (tx) => …)`.
 * **Where to use:** the product's persistence layer; one instance per service.
 * **Design:** framework-free core class extended by the product (Open/Closed); every collaborator arrives through
 * one dependencies object (Dependency Inversion); each public method is one way of opening a session (Single Responsibility per entry point).
 */
export class TenantTransactionRunner<TTransaction extends SessionStatementClient, TOperation extends string, TRole extends string> {
	private readonly _dependencies: TenantTransactionRunnerDependencies<TTransaction, TOperation, TRole>;

	/**
	 * Holds the collaborators every transaction needs.
	 *
	 * **How to use:** `super({ database, rls, catalogue, requestOperations, logger, correlationId })` from the product's subclass.
	 * **Where to use:** the product's transaction runner constructor.
	 * **Design:** constructor injection (Dependency Inversion).
	 */
	public constructor(dependencies: TenantTransactionRunnerDependencies<TTransaction, TOperation, TRole>) {
		this._dependencies = dependencies;
	}

	/**
	 * One transaction for a tenant user, with its encryption purpose stamped as the actor purpose.
	 *
	 * **How to use:** `await runner.withTenantTransaction({ userId, tenantId, purpose: "orders.read" }, (tx) => tx.order.findMany())`.
	 * **Where to use:** tenant-scoped use cases running for an authenticated user.
	 * **Design:** Template Method-style sequence (connect → check out as the user → stamp the session → run the handler).
	 */
	public async withTenantTransaction<TResult>(context: TenantDatabaseContext, handler: (tx: TTransaction) => Promise<TResult>): Promise<TResult> {
		await this._dependencies.database.ensureConnected();
		const correlationId: string = this._dependencies.correlationId();
		return this.checkedOutAs(this._dependencies.rls.user(context.userId, context.tenantId, true), () =>
			this._dependencies.database.$transaction(async (tx: TTransaction): Promise<TResult> => {
				await applySessionVariables(tx, {
					role: this._dependencies.catalogue.defaultRole,
					currentUserId: context.userId,
					currentTenantId: context.tenantId,
					rlsBypass: "false",
					systemOperation: UNSET_SESSION_VALUE,
					// A user's tenant transaction never carries an API-key principal (cleared, not inherited from the checkout).
					currentApiKeyId: UNSET_SESSION_VALUE,
					currentApiKeyLocationId: UNSET_SESSION_VALUE,
					actorPurpose: context.purpose,
					correlationId,
				});
				return handler(tx);
			}),
		);
	}

	/**
	 * One transaction stamped with the scope's RLS session. A user scope that requires an explicit tenant and has
	 * none fails closed ({@link MissingTenantContextError}) before any connection is used. A system scope also
	 * writes the audit line, once per operation per request (every call outside a request).
	 *
	 * **How to use:** `await runner.withRlsContext({ context: rls.apiKey(keyId, tenantId, null), reason: null }, (tx) => …)`.
	 * **Where to use:** code that already holds an explicit RLS scope (an API-key request, a job, a system operation).
	 * **Design:** one entry point for every scope kind, branching only on the discriminated union (session mapping lives in `rlsSessionVariables`).
	 */
	public async withRlsContext<TResult>(scope: RlsTransactionScope<TOperation, TRole>, handler: (tx: TTransaction) => Promise<TResult>): Promise<TResult> {
		assertExplicitContext(scope.context);
		await this._dependencies.database.ensureConnected();
		const correlationId: string = this._dependencies.correlationId();
		if (scope.context.kind === "system") {
			const operation: TOperation = this._dependencies.catalogue.parse(scope.context.systemOperation);
			const reason: string = requireSystemReason(scope.reason);
			if (!this._dependencies.requestOperations.isRecorded(operation)) {
				this.logAudit(operation, {
					event: "rls.system_operation",
					operation,
					role: this._dependencies.catalogue.roleOf(operation),
					reason,
					actorUserId: scope.context.userId,
					correlationId,
				});
				this._dependencies.requestOperations.record(operation);
			}
			return this.inSession(scope.context, correlationId, reason, handler);
		}
		return this.inSession(scope.context, correlationId, null, handler);
	}

	/**
	 * One transaction under the session already bound to this call (a request scope or a job). A missing session fails closed.
	 *
	 * **How to use:** `await runner.withBoundSession("orders.export", (tx) => …)`; `reason` is used only when the bound scope is a system one.
	 * **Where to use:** repositories and handlers that run inside a request or job scope and should not rebuild it.
	 * **Design:** thin delegation to {@link withRlsContext} (DRY; the scope comes from the ambient context).
	 */
	public withBoundSession<TResult>(reason: string, handler: (tx: TTransaction) => Promise<TResult>): Promise<TResult> {
		const context: RlsContext<TOperation, TRole> = this._dependencies.rls.current();
		return this.withRlsContext({ context, reason: context.kind === "system" ? reason : null }, handler);
	}

	/**
	 * One transaction under an allowlisted system operation: its role (`SET ROLE`), `app.rls_bypass`, the operation
	 * name and the correlation id, all transaction-local. Every call is audited: the log line, and the operation on
	 * the current request's audit entry.
	 *
	 * **How to use:** `await runner.withSystemOperation({ operation: "outbox.relay", reason: "relay batch", actorUserId: null }, (tx) => …)`.
	 * **Where to use:** allowlisted background or cross-tenant work that must bypass row-level security.
	 * **Design:** allowlist re-check + audit before the bypass (security by default; the catalogue is the single source of truth).
	 */
	public async withSystemOperation<TResult>(context: SystemDatabaseContext<TOperation>, handler: (tx: TTransaction) => Promise<TResult>): Promise<TResult> {
		// Runtime re-check: the type already restricts the name, but a value can still arrive from configuration.
		const operation: TOperation = this._dependencies.catalogue.parse(context.operation);
		const role: TRole = this._dependencies.catalogue.roleOf(operation);
		await this._dependencies.database.ensureConnected();
		const correlationId: string = this._dependencies.correlationId();
		this.logAudit(operation, { event: "rls.system_operation", operation, role, reason: context.reason, actorUserId: context.actorUserId, correlationId });
		this._dependencies.requestOperations.record(operation);
		return this.checkedOutAs(this._dependencies.rls.system(operation, context.actorUserId), () =>
			this._dependencies.database.$transaction(async (tx: TTransaction): Promise<TResult> => {
				await applySessionVariables(tx, {
					role,
					currentUserId: context.actorUserId ?? UNSET_SESSION_VALUE,
					currentTenantId: UNSET_SESSION_VALUE,
					rlsBypass: "true",
					systemOperation: context.operation,
					currentApiKeyId: UNSET_SESSION_VALUE,
					currentApiKeyLocationId: UNSET_SESSION_VALUE,
					actorPurpose: context.reason,
					correlationId,
				});
				return handler(tx);
			}),
		);
	}

	/**
	 * The audit line, at info — or at debug for a `routine` (polled) operation.
	 *
	 * **Design:** private helper; the level comes from the catalogue (data-driven, no per-operation branches).
	 */
	private logAudit(operation: TOperation, entry: SystemOperationAuditEntry<TOperation, TRole>): void {
		if (this._dependencies.catalogue.auditLevelOf(operation) === "routine") {
			this._dependencies.logger.debug(entry);
			return;
		}
		this._dependencies.logger.log(entry);
	}

	/**
	 * One transaction checked out as `context`, with the context's session variables stamped first.
	 *
	 * **Design:** private helper shared by every scope kind (DRY).
	 */
	private inSession<TResult>(
		context: RlsContext<TOperation, TRole>,
		correlationId: string,
		reason: string | null,
		handler: (tx: TTransaction) => Promise<TResult>,
	): Promise<TResult> {
		return this.checkedOutAs(context, () =>
			this._dependencies.database.$transaction(async (tx: TTransaction): Promise<TResult> => {
				await applySessionVariables(tx, { ...rlsSessionVariables(context), actorPurpose: reason ?? UNSET_SESSION_VALUE, correlationId });
				return handler(tx);
			}),
		);
	}

	/**
	 * Runs one transaction with its OWN scope bound for the connection checkout: the pool stamps a new connection
	 * from the RLS context in scope, and the caller's scope (a tenant user with no tenant) would refuse a checkout
	 * this transaction is entitled to. The transaction then sets its session transaction-locally.
	 *
	 * **Design:** private helper binding the async-local scope around the checkout.
	 */
	private checkedOutAs<TResult>(context: RlsContext<TOperation, TRole>, transaction: () => Promise<TResult>): Promise<TResult> {
		return this._dependencies.rls.storage.run(context, transaction);
	}
}
