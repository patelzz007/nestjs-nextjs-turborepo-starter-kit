// ============================================
// infrastructure/backup/pg-connection.ts — the one-off PostgreSQL connections of the backup tools
// ============================================
// The dump and the restore drill talk to PostgreSQL with their own logins (never the API's pool): a `pg` client
// per use, opened and closed by the adapter. This is the part of the client they use, so a test hands them a
// scripted connection instead (unit tests reach no database).

import { Client } from "pg";

/** One result row, as the driver hands it back (each adapter reads it through zod). */
export type PgRow = Readonly<Record<string, string | number | boolean | null>>;

export interface PgConnection {
	/** Resolves once connected (`pg` resolves the client itself, which callers ignore). */
	connect(): Promise<object | undefined>;
	query(text: string): Promise<{ readonly rows: readonly PgRow[] }>;
	end(): Promise<void>;
}

/** Opens a connection to `connectionString` (not yet connected). */
export type PgConnect = (connectionString: string) => PgConnection;

/** A `pg` client for `connectionString`. */
export function pgConnection(connectionString: string): PgConnection {
	return new Client({ connectionString });
}
