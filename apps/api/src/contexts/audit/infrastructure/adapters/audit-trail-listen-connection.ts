// The audit trail's live signal: the channel its triggers notify
// (prisma/security/triggers.ts) and the injection token of the
// listen connection (src/platform/infrastructure/database/pg-listen-connection.ts).

import type { TypedConfigService } from "../../../../config/typed-config.service";
import { PgListenConnection, type OpenListenConnection } from "../../../../platform/infrastructure/database/pg-listen-connection";

/** The PostgreSQL channel the audit trail's triggers notify. */
export const AUDIT_TRAIL_CHANNEL = "audit_trail";

export const AUDIT_TRAIL_LISTEN_CONNECTION = Symbol("AUDIT_TRAIL_LISTEN_CONNECTION");

/** Opens the audit trail's own session connection (`database.sessionUrl`: LISTEN needs a session, not a pooled one). */
export function auditTrailListenConnection(config: Pick<TypedConfigService, "database">): OpenListenConnection {
	return (): PgListenConnection => new PgListenConnection(config.database.sessionUrl, "audit-trail-listener");
}
