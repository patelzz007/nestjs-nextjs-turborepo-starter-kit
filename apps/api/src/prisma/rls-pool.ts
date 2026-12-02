import { Pool, type PoolClient, type PoolConfig } from "pg";

import { CaughtValueSchema, ThrownErrorSchema, type CaughtValue } from "@workspace/shared";

import { DATABASE_CONNECT_TIMEOUT_MS } from "./database-pool.constants";
import { DEFAULT_DATABASE_ROLE } from "./system-operation.registry";

/** Pool settings the caller must decide explicitly (from the validated config). */
export type RlsPoolConfig = PoolConfig & Required<Pick<PoolConfig, "connectionString" | "max" | "idleTimeoutMillis" | "allowExitOnIdle">>;

type ConnectCallback = CheckoutCallback<PoolClient>;

/**
 * Pool that switches every checkout to `app_runtime` (`SET ROLE`). The
 * superuser `DATABASE_URL` would bypass row-level security otherwise.
 * Identity settings (`app.current_user_id`, tenant, bypass, system operation)
 * are not copied onto the connection: `TenantTransactionService` sets them
 * transaction-locally, and they end when the transaction ends.
 *
 * `pg.Pool.query` checks out via `connect(callback)`. Overriding only the
 * Promise form drops that callback and hangs every query (API never listens,
 * Swagger/login look “dead”).
 */
export class RlsPool extends Pool {
	/**
	 * Pool tuning for Fastify's concurrent request model comes from the
	 * validated config (DB_POOL_MAX, DB_IDLE_TIMEOUT_MS; exit-on-idle only
	 * outside production) — the pool itself never reads the environment.
	 */
	public constructor(config: RlsPoolConfig) {
		super({
			...config,
			connectionTimeoutMillis: config.connectionTimeoutMillis ?? DATABASE_CONNECT_TIMEOUT_MS,
		});
	}

	public override connect(): Promise<PoolClient>;
	public override connect(callback: ConnectCallback): void;
	public override connect(callback?: ConnectCallback): Promise<PoolClient> | void {
		const ready: Promise<PoolClient> = this.checkoutWithRls();
		if (callback === undefined) {
			return ready;
		}
		deliverCheckout(ready, callback);
	}

	private async checkoutWithRls(): Promise<PoolClient> {
		return stampCheckout(await super.connect());
	}
}

/** A checked-out connection: stamped with a statement, given back with `release` (a `pg` `PoolClient` is one). */
export interface CheckedOutConnection extends RlsSessionConnection {
	release(err?: Error | boolean): void;
}

/** `pg`'s callback form of a checkout: an error, or the connection and how to give it back. */
export type CheckoutCallback<TClient> = (err: Error | undefined, client?: TClient, done?: (release?: boolean | Error) => void) => void;

/** A thrown value as an `Error` carrying only its message (a non-error value gets `fallback`). */
export function checkoutError(error: CaughtValue | object, fallback: string): Error {
	const parsed = ThrownErrorSchema.safeParse(error);
	return new Error(parsed.success ? parsed.data.message : fallback);
}

/** Switch a fresh checkout to the runtime role; a connection that cannot be switched is destroyed, never reused. */
export async function stampCheckout<TClient extends CheckedOutConnection>(client: TClient): Promise<TClient> {
	try {
		await applyRlsSession(client);
		return client;
	} catch (error) {
		client.release(true);
		throw checkoutError(CaughtValueSchema.safeParse(error).data, "Failed to apply Postgres RLS session on pool checkout.");
	}
}

/** Hand a checkout to a callback-form caller (`pg.Pool.query` checks out this way). */
export function deliverCheckout<TClient extends CheckedOutConnection>(ready: Promise<TClient>, callback: CheckoutCallback<TClient>): void {
	void ready.then(
		(client: TClient): void => {
			callback(undefined, client, (release?: boolean | Error): void => {
				client.release(release);
			});
		},
		(error: object): void => {
			callback(checkoutError(error, "Failed to check out a Postgres client."));
		},
	);
}

/** The one thing the checkout needs from a connection: run a parameterized statement (a `pg` `PoolClient` is one). */
export interface RlsSessionConnection {
	query(sql: string, values: string[]): Promise<object>;
}

/**
 * Switch a checked-out connection to the restricted runtime role.
 * `set_config('role', …)` is `SET ROLE` with a bind parameter. Request identity
 * is not stamped here; a transaction sets it with `is_local = true`.
 */
export async function applyRlsSession(client: RlsSessionConnection): Promise<void> {
	await client.query("SELECT set_config('role', $1, false)", [DEFAULT_DATABASE_ROLE]);
}
