import type { TypedConfigService } from "../../../config/typed-config.service";
import { PgListenConnection, type OpenListenConnection } from "../../../platform/infrastructure/database/pg-listen-connection";

/** Opens the change listener's own database session (a LISTEN belongs to its connection), named in `pg_stat_activity`. */
export function githubListenConnection(config: Pick<TypedConfigService, "database">): OpenListenConnection {
	return (): PgListenConnection => new PgListenConnection(config.database.sessionUrl, "github-pull-request-listener");
}
