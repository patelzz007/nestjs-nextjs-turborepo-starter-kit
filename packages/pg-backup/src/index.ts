// @kit/pg-backup — full PostgreSQL dumps with the backup's own login: the right `pg_dump` (installed, or a Docker image
// when the installed one is older than the server), the connection kept out of process lists, and one-off connections.
export { pgConnection, type PgConnect, type PgConnection, type PgRow } from "./pg-connection";
export {
	majorOfPgDumpVersion,
	majorOfServerVersionNum,
	PgDump,
	pgEnvironment,
	type PgDumpAvailability,
	type PgDumpOptions,
	type PgDumpVersions,
	type RunningDump,
} from "./pg-dump";
