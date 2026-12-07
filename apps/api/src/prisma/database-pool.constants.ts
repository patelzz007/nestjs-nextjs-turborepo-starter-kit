// How long a checkout may wait for a connection is the kit's `DATABASE_CONNECT_TIMEOUT_MS` (`@kit/database`).

/**
 * The `application_name` each API pool connects with. PostgreSQL reports it on
 * every connection, and the data-change trail (ADR 051) records it on every
 * row change — so a write made outside a request's context still says which
 * pool made it.
 */
export const DATABASE_APPLICATION_NAME = {
	/** The request pool (`PrismaService`, `RlsPool`: SET ROLE app_runtime + RLS context). */
	request: "api",
	/** The system pool (`SystemPrismaService`: the deployment login, no RLS context). */
	system: "api-system",
} satisfies Record<string, string>;
