// ============================================
// pg-connection.ts — the one-off PostgreSQL connections of the backup tools
// ============================================
// The dump (and a product's restore drill) talk to PostgreSQL with their own logins — never the application's pool: a
// `pg` client per use, opened and closed by the tool. This is the part of the client they use, so a test hands them a
// scripted connection instead (unit tests reach no database).
//
// Design: Interface Segregation (only `connect` / `query` / `end`); Factory (`pgConnection`) behind a function type, so
// the tools depend on the port, not on `pg` (DIP).

import { Client } from "pg";

/** One result row, as the driver hands it back (each tool reads it through zod). */
export type PgRow = Readonly<Record<string, string | number | boolean | null>>;

/** The part of a `pg` client the backup tools use. */
export interface PgConnection {
	/** Resolves once connected (`pg` resolves the client itself, which callers ignore). */
	connect(): Promise<object | undefined>;
	/** Runs one statement. */
	query(text: string): Promise<{ readonly rows: readonly PgRow[] }>;
	/** Closes the connection. */
	end(): Promise<void>;
}

/** Opens a connection to `connectionString` (not yet connected). */
export type PgConnect = (connectionString: string) => PgConnection;

/**
 * A `pg` client for `connectionString`, not yet connected.
 *
 * **How to use:** the default `connect` of the backup tools; pass a scripted {@link PgConnect} in tests.
 * **Where to use:** wherever a tool needs a short-lived connection with its own login.
 * **Design:** Factory.
 */
export function pgConnection(connectionString: string): PgConnection {
	return new Client({ connectionString });
}
