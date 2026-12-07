import { routinePoller, runtime, tables, type SystemOperationGroup } from "./definition";

/** The operations console's RLS-bypassing operations (ADR 068): servers, metrics, alerts, backups, load tests, status page, docs sync (A-11). */
export const OPERATIONS_SYSTEM_OPERATIONS = {
	"operations.agent.report": routinePoller(
		"A server agent's report, authenticated by its own token (not a session): find the server by the token's digest, record its host facts and last-seen time, and its finished minute",
		tables("OpsServer", "OpsServerSample"),
	),
	"operations.console.read": runtime(
		"Read the operations console — servers, metric history, alerts, settings, backups and load tests, with the names of who asked for them — after the SERVER_METRIC / DATABASE_BACKUP / LOAD_TEST permission check",
		tables(
			"OpsServer",
			"OpsServerSample",
			"OpsInstanceSample",
			"OpsDependencySample",
			"OpsAlert",
			"OpsSettings",
			"OpsBackup",
			"LoadTestRun",
			"LoadTestPoint",
			"LoadTestStepStat",
			"User",
			"Tenant",
		),
	),
	"operations.servers.write": runtime(
		"SuperAdmin: register a server, rotate its agent token or revoke it (reading the alert settings for the server's health in the answer)",
		tables("OpsServer", "OpsSettings"),
	),
	"operations.settings.write": runtime("SuperAdmin: change the alert thresholds and recipients, the backup schedule or the load-test caps", tables("OpsSettings")),
	"operations.monitor.collect": routinePoller(
		"Once a minute, on one instance: record the dependencies' minute, evaluate the alert rules against servers, instances, dependencies and endpoints, open / update / resolve alerts, notify every SuperAdmin, Admin and Platform Developer (ADR 070) and email the extra recipients",
		tables("OpsServer", "OpsServerSample", "OpsDependencySample", "OpsAlert", "OpsSettings", "User", "UserRole", "Role", "Notification", "EmailLog", "OutboxEvent"),
	),
	"operations.instance.record": routinePoller("Once a minute, each instance: write its own finished minute of process and request metrics", tables("OpsInstanceSample")),
	"operations.history.maintain": routinePoller(
		"Hourly: roll the past hour's minute rows up into hourly rows, and remove history past its retention (minutes 7 days, hours 1 year)",
		tables("OpsServerSample", "OpsInstanceSample", "OpsDependencySample"),
	),
	"operations.backup.write": runtime(
		"SuperAdmin: queue a backup, pin or unpin one, delete one, or change the backup schedule, after the DATABASE_BACKUP permission check",
		tables("OpsBackup", "OpsSettings", "User"),
	),
	"operations.backup.restore_drill": runtime(
		"Weekly: restore the latest backup into a throwaway database, check it, drop it, and record the drill (enhancement 2.6)",
		tables("OpsBackup", "OpsRestoreDrill"),
	),
	"operations.backup.run": runtime(
		"BullMQ worker: take a queued backup (or queue the scheduled one) and record how it went; prune backups past their retention",
		tables("OpsBackup", "OpsSettings"),
	),
	"operations.status.public_read": runtime(
		"Anyone, signed in or not: the public status page's incidents and their updates (enhancement 4.5), never who posted them",
		tables("StatusIncident", "StatusIncidentUpdate"),
	),
	"operations.status.read": runtime(
		"Staff: the status page's incidents with their updates and who posted them, after the STATUS_INCIDENT permission check",
		tables("StatusIncident", "StatusIncidentUpdate", "User"),
	),
	"operations.status.write": runtime(
		"Staff: open a status-page incident or post an update on one (resolving it with the last), after the STATUS_INCIDENT permission check",
		tables("StatusIncident", "StatusIncidentUpdate"),
	),
	"load_test.write": runtime(
		"Start, abort or configure a load test after the LOAD_TEST permission check; provision the Load Test tenant, its store, roles, rewards (each showing the tenant's READY load-test picture, locked like any reward image) and load-test users on first use",
		tables(
			"LoadTestRun",
			"OpsSettings",
			"User",
			"UserRole",
			"Role",
			"RolePermission",
			"Permission",
			"Tenant",
			"Location",
			"Membership",
			"MembershipLocationScope",
			"Reward",
			"RewardLocationScope",
			"RewardImage",
			"StoredFile",
			"RewardLegalAcceptance",
			"TenantMerchantProfile",
		),
	),
	"load_test.record": runtime(
		"Record a load test's progress and outcome as the load runner reports it, with the servers' CPU for its automatic abort",
		tables("LoadTestRun", "LoadTestPoint", "LoadTestStepStat", "OpsServer", "OpsServerSample"),
	),
	"load_test.purge": runtime(
		"SuperAdmin: HARD-delete what load tests created — the load-test users' sessions, claims and their redemptions, sales, challenges and notifications, and every reward of the tenant except the provisioned ones (the users, their store, roles, legal acceptances, the provisioned rewards and the picture they show stay for the next run) — inside the Load Test tenant only (ADR 068, exception 2)",
		tables(
			"Tenant",
			"User",
			"RefreshToken",
			"TwoFactorLoginChallenge",
			"Reward",
			"RewardLocationScope",
			"RewardImage",
			"RewardAuditLog",
			"RewardClaim",
			"RewardOtpChallenge",
			"RewardClaimHold",
			"RewardNotification",
			"RewardRedemption",
			"RewardSale",
			"LoadTestRun",
		),
	),
	"docs_publishing.record": runtime(
		"Record a docs sync run the sync reported, authenticated by its own token (bypass-only DocsSyncRun, ADR 084); also prunes rows past the retention",
		tables("DocsSyncRun"),
	),
	"docs_publishing.read": runtime(
		"Read the docs sync runs for the Operations console (bypass-only DocsSyncRun, ADR 084), only after the DOCS_SYNC permission check",
		tables("DocsSyncRun"),
	),
} satisfies SystemOperationGroup;
