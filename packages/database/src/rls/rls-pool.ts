import { Pool, type PoolClient, type PoolConfig } from "pg";
import { z } from "zod";

import { CaughtValueSchema, type CaughtValue } from "@kit/core/contracts";

/**
 * How long a pool checkout may wait for a new Postgres connection before it fails — a dead or unreachable
 * database surfaces as an error within this bound instead of hanging requests until the server's own timeouts.
 */
export const DATABASE_CONNECT_TIMEOUT_MS = 5_000;

/** A thrown value that carries a message and nothing else (the same check as before the move: strict). */
const ThrownErrorSchema = z.object({ message: z.string() }).strict();

/**
 * Pool settings the caller must decide explicitly (from its validated config), plus the restricted role every
 * checkout switches to: a login that could bypass row-level security never runs a query as itself.
 */
export type RlsPoolConfig = PoolConfig &
	Required<Pick<PoolConfig, "connectionString" | "max" | "idleTimeoutMillis" | "allowExitOnIdle">> & {
		/** The PostgreSQL role every checkout switches to (`SET ROLE`): NOLOGIN, NOBYPASSRLS, so policies always apply. */
		readonly runtimeRole: string;
	};

type ConnectCallback = CheckoutCallback<PoolClient>;

/**
 * Pool that switches every checkout to the runtime role (`SET ROLE`). The login in the connection string would
 * bypass row-level security otherwise. Identity settings (`app.current_user_id`, tenant, bypass, system operation)
 * are not copied onto the connection: the tenant transaction sets them transaction-locally, and they end when the
 * transaction ends.
 *
 * `pg.Pool.query` checks out via `connect(callback)`. Overriding only the Promise form drops that callback and
 * hangs every query, so both forms are overridden.
 *
 * **How to use:** `new PrismaPg(new RlsPool({ connectionString, runtimeRole: "app_runtime", max: 10 }))`.
 * **Where to use:** the one database pool of a service that relies on row-level security.
 * **Design:** subclass of `pg.Pool` (Liskov: a drop-in pool) adding one checkout step (Template Method override).
 */
export class RlsPool extends Pool {
	private readonly _runtimeRole: string;

	/**
	 * Pool tuning comes from the caller's validated config; the pool itself never reads the environment.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection of configuration.
	 */
	public constructor(config: RlsPoolConfig) {
		const { runtimeRole, ...poolConfig } = config;
		super({
			...poolConfig,
			connectionTimeoutMillis: poolConfig.connectionTimeoutMillis ?? DATABASE_CONNECT_TIMEOUT_MS,
		});
		this._runtimeRole = runtimeRole;
	}

	public override connect(): Promise<PoolClient>;
	public override connect(callback: ConnectCallback): void;
	/**
	 * A checkout switched to the runtime role, in either of `pg`'s forms (Promise, or callback).
	 *
	 * **How to use:** called by `pg` and Prisma's adapter; rarely directly.
	 * **Where to use:** wherever a `pg.Pool` is expected.
	 * **Design:** overridden template step (both overloads, so `Pool.query` keeps working).
	 */
	public override connect(callback?: ConnectCallback): Promise<PoolClient> | void {
		const ready: Promise<PoolClient> = this.checkoutWithRls();
		if (callback === undefined) {
			return ready;
		}
		deliverCheckout(ready, callback);
	}

	/**
	 * The parent's checkout, stamped with the runtime role.
	 *
	 * **Design:** helper behind {@link connect}.
	 */
	private async checkoutWithRls(): Promise<PoolClient> {
		return stampCheckout(await super.connect(), this._runtimeRole);
	}
}

/** A checked-out connection: stamped with a statement, given back with `release` (a `pg` `PoolClient` is one). */
export interface CheckedOutConnection extends RlsSessionConnection {
	release(err?: Error | boolean): void;
}

/** `pg`'s callback form of a checkout: an error, or the connection and how to give it back. */
export type CheckoutCallback<TClient> = (err: Error | undefined, client?: TClient, done?: (release?: boolean | Error) => void) => void;

/**
 * A thrown value as an `Error` carrying only its message (a non-error value gets `fallback`).
 *
 * **How to use:** `throw checkoutError(caught, "Failed to …")`.
 * **Where to use:** checkout failure paths.
 * **Design:** pure normalisation (no driver internals leak).
 */
export function checkoutError(error: CaughtValue | object, fallback: string): Error {
	const parsed = ThrownErrorSchema.safeParse(error);
	return new Error(parsed.success ? parsed.data.message : fallback);
}

/**
 * Switch a fresh checkout to `runtimeRole`; a connection that cannot be switched is destroyed, never reused.
 *
 * **How to use:** `const client = await stampCheckout(await pool.connect(), role)`.
 * **Where to use:** any custom pool that must enforce the runtime role.
 * **Design:** guard step (security: an unswitched connection never serves a query).
 */
export async function stampCheckout<TClient extends CheckedOutConnection>(client: TClient, runtimeRole: string): Promise<TClient> {
	try {
		await applyRlsSession(client, runtimeRole);
		return client;
	} catch (error) {
		client.release(true);
		throw checkoutError(CaughtValueSchema.safeParse(error).data, "Failed to apply Postgres RLS session on pool checkout.");
	}
}

/** A checkout that settled: the connection, or the error the caller is told. */
type SettledCheckout<TClient> = { readonly ok: true; readonly client: TClient } | { readonly ok: false; readonly error: Error };

/**
 * Waits for a checkout without ever rejecting, so the callback below is called exactly once.
 *
 * **Design:** promise → result-union adapter.
 */
async function settled<TClient>(ready: Promise<TClient>): Promise<SettledCheckout<TClient>> {
	try {
		return { ok: true, client: await ready };
	} catch (error) {
		return { ok: false, error: checkoutError(CaughtValueSchema.safeParse(error).data, "Failed to check out a Postgres client.") };
	}
}

/**
 * Hand a checkout to a callback-form caller (`pg.Pool.query` checks out this way).
 *
 * **How to use:** `deliverCheckout(readyPromise, callback)`.
 * **Where to use:** the callback overload of a pool's `connect`.
 * **Design:** Adapter (Promise → node-style callback, called exactly once).
 */
export function deliverCheckout<TClient extends CheckedOutConnection>(ready: Promise<TClient>, callback: CheckoutCallback<TClient>): void {
	void settled(ready).then((checkout: SettledCheckout<TClient>): void => {
		if (!checkout.ok) {
			callback(checkout.error);
			return;
		}
		callback(undefined, checkout.client, (release?: boolean | Error): void => {
			checkout.client.release(release);
		});
	});
}

/** The one thing the checkout needs from a connection: run a parameterized statement (a `pg` `PoolClient` is one). */
export interface RlsSessionConnection {
	query(sql: string, values: string[]): Promise<object>;
}

/**
 * Switch a checked-out connection to the restricted runtime role. `set_config('role', …)` is `SET ROLE` with a
 * bind parameter. Request identity is not stamped here; a transaction sets it with `is_local = true`.
 *
 * **How to use:** `await applyRlsSession(client, "app_runtime")`.
 * **Where to use:** right after checking a connection out.
 * **Design:** one parameterized statement (no SQL injection through the role name).
 */
export async function applyRlsSession(client: RlsSessionConnection, runtimeRole: string): Promise<void> {
	await client.query("SELECT set_config('role', $1, false)", [runtimeRole]);
}
