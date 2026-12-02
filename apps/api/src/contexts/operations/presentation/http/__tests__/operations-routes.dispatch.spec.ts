import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { callHandler, describeRoutes, mountWithRecorder, sent, type Mounted } from "../../../../../../e2e/support/controller-harness";
import { RecordingReply } from "../../../../../../e2e/support/fake-reply";
import { accessToken, refreshToken } from "../../../../../../e2e/support/http-execution-context";
import { AuthorizationError } from "../../../../../platform/application/errors/app-error";
import {
	CreateOpsBackupCommand,
	DeleteOpsBackupCommand,
	IssueOpsBackupDownloadCommand,
	PinOpsBackupCommand,
	UpdateOpsBackupScheduleCommand,
} from "../../../application/commands/backups/backup.commands";
import { AbortLoadTestCommand, PurgeLoadTestDataCommand, StartLoadTestCommand, UpdateLoadTestCapsCommand } from "../../../application/commands/load-tests/load-test.commands";
import { RecordAgentReportCommand } from "../../../application/commands/record-agent-report/record-agent-report.command";
import { RegisterOpsServerCommand } from "../../../application/commands/register-ops-server/register-ops-server.command";
import { RevokeOpsServerCommand } from "../../../application/commands/revoke-ops-server/revoke-ops-server.command";
import { RotateOpsServerTokenCommand } from "../../../application/commands/rotate-ops-server-token/rotate-ops-server-token.command";
import { OpenStatusIncidentCommand, PostStatusIncidentUpdateCommand } from "../../../application/commands/status-page/status-page.commands";
import { UpdateOpsAlertSettingsCommand } from "../../../application/commands/update-ops-alert-settings/update-ops-alert-settings.command";
import { OpsBackupNotFoundError } from "../../../domain/errors/operations.errors";
import { OperationsAgentController } from "../operations-agent.controller";
import { OperationsBackupFileController, OperationsBackupsController } from "../operations-backups.controller";
import { OperationsLoadTestsController } from "../operations-load-tests.controller";
import { OperationsQueuesController } from "../operations-queues.controller";
import { OperationsStatusController, PublicStatusController } from "../operations-status.controller";
import { OperationsTrafficController } from "../operations-traffic.controller";
import { OperationsController } from "../operations.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the services' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const SERVICE_ACTOR = { kind: "api_key", apiKeyId: "key-1" };
const OK = { ok: true };
const BACKUP_ID = "0199d0c0-0000-7000-8000-0000000000b1";
const BACKUP = { backupId: BACKUP_ID };
const RANGE = { range: "24h" };
const REPORT = { hostname: "web-1" };
const SETTINGS = { cpuPercent: 90 };
/** When the caller last passed a second factor (milliseconds since the epoch). */
const MFA_ASSURED_AT = 1_767_225_600_000;

describeRoutes(OperationsAgentController, "controller", [
	{
		handler: "report",
		args: [ACTOR, "Bearer agent-token", REPORT],
		calls: "execute",
		with: [sent(RecordAgentReportCommand, { actor: ACTOR, token: "agent-token", report: REPORT })],
	},
	{ handler: "report", args: [ACTOR, undefined, REPORT], calls: "execute", with: [sent(RecordAgentReportCommand, { actor: ACTOR, token: null, report: REPORT })] },
]);

describeRoutes(OperationsBackupsController, "controller", [
	{ handler: "backups", args: [ACTOR], calls: "backups", with: [ACTOR] },
	{ handler: "create", args: [ACTOR], calls: "execute", with: [sent(CreateOpsBackupCommand, { actor: ACTOR })] },
	{ handler: "schedule", args: [ACTOR, SETTINGS], calls: "execute", with: [sent(UpdateOpsBackupScheduleCommand, { actor: ACTOR, schedule: SETTINGS })] },
	{ handler: "pin", args: [ACTOR, BACKUP, { pinned: true }], calls: "execute", with: [sent(PinOpsBackupCommand, { actor: ACTOR, backupId: BACKUP_ID, pinned: true })] },
	{
		handler: "download",
		args: [ACTOR, accessToken({ mfaAssuredAt: MFA_ASSURED_AT }), BACKUP],
		calls: "execute",
		with: [sent(IssueOpsBackupDownloadCommand, { actor: ACTOR, backupId: BACKUP_ID, mfaAssuredAt: MFA_ASSURED_AT })],
	},
	{
		handler: "download",
		args: [ACTOR, accessToken(), BACKUP],
		calls: "execute",
		with: [sent(IssueOpsBackupDownloadCommand, { actor: ACTOR, backupId: BACKUP_ID, mfaAssuredAt: null })],
	},
	{
		handler: "download",
		args: [ACTOR, refreshToken(), BACKUP],
		calls: "execute",
		with: [sent(IssueOpsBackupDownloadCommand, { actor: ACTOR, backupId: BACKUP_ID, mfaAssuredAt: null })],
	},
	{ handler: "remove", args: [ACTOR, BACKUP], calls: "execute", with: [sent(DeleteOpsBackupCommand, { actor: ACTOR, backupId: BACKUP_ID })] },
]);

describe("OperationsBackupFileController.file", () => {
	let mounted: Mounted<OperationsBackupFileController>;

	beforeAll(async () => {
		mounted = await mountWithRecorder(OperationsBackupFileController, "controller");
	});

	afterAll(async () => {
		await mounted.close();
	});

	it("spends the ticket, then streams the backup as an uncached attachment", async () => {
		const stream = { kind: "dump-stream" };
		const reply = new RecordingReply();
		mounted.recorder.reset();
		mounted.recorder.answer("takeTicket", BACKUP_ID);
		mounted.recorder.answer("backupFile", { fileName: "backup.dump", stream });

		await callHandler(mounted.instance, "file", [SERVICE_ACTOR, BACKUP, { ticket: "ticket-1" }, reply]);

		expect(mounted.recorder.calls).toEqual([
			{ method: "takeTicket", args: ["ticket-1"] },
			{ method: "backupFile", args: [SERVICE_ACTOR, BACKUP_ID] },
		]);
		expect(reply.headers.get("Content-Disposition")).toBe('attachment; filename="backup.dump"');
		expect(reply.headers.get("Cache-Control")).toBe("no-store");
		expect(reply.sentBody).toBe(stream);
	});

	it.each([
		["a spent or unknown ticket", null],
		["a ticket for another backup", "0199d0c0-0000-7000-8000-0000000000b2"],
	])("answers 404 for %s, without reading the backup", async (_case, ticketFor: string | null) => {
		mounted.recorder.reset();
		mounted.recorder.answer("takeTicket", ticketFor);

		await expect(callHandler(mounted.instance, "file", [SERVICE_ACTOR, BACKUP, { ticket: "ticket-1" }, new RecordingReply()])).rejects.toThrow(OpsBackupNotFoundError);
		expect(mounted.recorder.callsTo("backupFile")).toEqual([]);
	});
});

describeRoutes(OperationsLoadTestsController, "controller", [
	{ handler: "overview", args: [ACTOR], calls: "loadTests", with: [ACTOR] },
	{ handler: "start", args: [ACTOR, SETTINGS], calls: "execute", with: [sent(StartLoadTestCommand, { actor: ACTOR, input: SETTINGS })] },
	{ handler: "caps", args: [ACTOR, SETTINGS], calls: "execute", with: [sent(UpdateLoadTestCapsCommand, { actor: ACTOR, caps: SETTINGS })] },
	{ handler: "purge", args: [ACTOR], calls: "execute", with: [sent(PurgeLoadTestDataCommand, { actor: ACTOR })] },
	{ handler: "run", args: [ACTOR, { runId: "run-1" }], calls: "loadTest", with: [ACTOR, "run-1"] },
	{ handler: "abort", args: [ACTOR, { runId: "run-1" }], calls: "execute", with: [sent(AbortLoadTestCommand, { actor: ACTOR, runId: "run-1" })] },
]);

const JOB = { queueName: "email", jobId: "job-1" };

describeRoutes(OperationsQueuesController, "controller", [
	{ handler: "list", args: [], calls: "list", with: [] },
	{ handler: "failed", args: [{ queueName: "email" }], calls: "failedJobs", with: ["email"] },
	{ handler: "retry", args: [JOB, { reason: "Provider back" }], calls: "retry", with: ["email", "job-1"], replies: OK },
	{ handler: "discard", args: [JOB, { reason: "Obsolete" }], calls: "discard", with: ["email", "job-1"], replies: OK },
]);

describeRoutes(PublicStatusController, "controller", [{ handler: "page", args: [ACTOR], calls: "publicPage", with: [ACTOR] }]);

describeRoutes(OperationsStatusController, "controller", [
	{ handler: "list", args: [ACTOR], calls: "incidents", with: [ACTOR] },
	{ handler: "detail", args: [ACTOR, { incidentId: "incident-1" }], calls: "incident", with: [ACTOR, "incident-1"] },
	{ handler: "open", args: [ACTOR, { title: "Slow logins" }], calls: "execute", with: [sent(OpenStatusIncidentCommand, { actor: ACTOR, input: { title: "Slow logins" } })] },
	{
		handler: "post",
		args: [ACTOR, { incidentId: "incident-1" }, { message: "Fixed" }],
		calls: "execute",
		with: [sent(PostStatusIncidentUpdateCommand, { actor: ACTOR, incidentId: "incident-1", input: { message: "Fixed" } })],
	},
]);

const OVERRIDE = { tenantId: "org-1", limit: 500 };

describeRoutes(OperationsTrafficController, "controller", [
	{ handler: "rateLimits", args: [], calls: "rateLimits", with: [] },
	{ handler: "overrides", args: [ACTOR], calls: "overrides", with: ["user-1"], answer: [OVERRIDE], replies: [OVERRIDE] },
	{ handler: "setOverride", args: [ACTOR, OVERRIDE], calls: "setOverride", with: [OVERRIDE, "user-1"] },
	{ handler: "removeOverride", args: [ACTOR, { overrideId: "override-1" }], calls: "removeOverride", with: ["override-1", "user-1"], replies: OK },
	{ handler: "liftPenalty", args: [{ key: "ip:203.0.113.9" }], calls: "liftPenalty", with: [{ key: "ip:203.0.113.9" }], replies: OK },
	{ handler: "cache", args: [], calls: "cache", with: [] },
	{ handler: "flushCache", args: [{ prefix: "flags" }], calls: "flushCache", with: [{ prefix: "flags" }], replies: OK },
]);

describe("OperationsTrafficController staff checks", () => {
	it("refuses a rate-limit change from anyone but a signed-in staff member", async () => {
		const mounted = await mountWithRecorder(OperationsTrafficController, "controller");

		await expect(callHandler(mounted.instance, "setOverride", [SERVICE_ACTOR, OVERRIDE])).rejects.toThrow(AuthorizationError);
		expect(mounted.recorder.calls).toEqual([]);
		await mounted.close();
	});
});

const SERVER = { serverId: "server-1" };

describeRoutes(OperationsController, "controller", [
	{ handler: "overview", args: [ACTOR], calls: "overview", with: [ACTOR] },
	{ handler: "servers", args: [ACTOR], calls: "servers", with: [ACTOR] },
	{ handler: "register", args: [ACTOR, REPORT], calls: "execute", with: [sent(RegisterOpsServerCommand, { actor: ACTOR, input: REPORT })] },
	{ handler: "server", args: [ACTOR, SERVER], calls: "server", with: [ACTOR, "server-1"] },
	{ handler: "serverHistory", args: [ACTOR, SERVER, RANGE], calls: "serverHistory", with: [ACTOR, "server-1", "24h"] },
	{ handler: "rotateToken", args: [ACTOR, SERVER], calls: "execute", with: [sent(RotateOpsServerTokenCommand, { actor: ACTOR, serverId: "server-1" })] },
	{ handler: "revoke", args: [ACTOR, SERVER], calls: "execute", with: [sent(RevokeOpsServerCommand, { actor: ACTOR, serverId: "server-1" })] },
	{ handler: "instances", args: [], calls: "instances", with: [] },
	{ handler: "instanceHistory", args: [ACTOR, { instanceId: "api-1" }, RANGE], calls: "instanceHistory", with: [ACTOR, "api-1", "24h"] },
	{ handler: "dependencies", args: [], calls: "dependencies", with: [] },
	{ handler: "dependencyHistory", args: [ACTOR, { dependency: "redis" }, RANGE], calls: "dependencyHistory", with: [ACTOR, "redis", "24h"] },
	{ handler: "alerts", args: [ACTOR, { status: "open" }], calls: "alerts", with: [ACTOR, "open"] },
	{ handler: "alertSettings", args: [ACTOR], calls: "alertSettings", with: [ACTOR] },
	{ handler: "updateAlertSettings", args: [ACTOR, SETTINGS], calls: "execute", with: [sent(UpdateOpsAlertSettingsCommand, { actor: ACTOR, settings: SETTINGS })] },
]);
