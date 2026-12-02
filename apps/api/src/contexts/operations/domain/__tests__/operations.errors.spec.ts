import { describe, expect, it } from "vitest";

import { DomainErrorCodeSchema } from "../../../../platform/domain/errors/error-codes";
import {
	LoadTestAlreadyRunningError,
	LoadTestEndpointInvalidError,
	LoadTestingDisabledError,
	LoadTestNotFoundError,
	LoadTestNotRunningError,
	LoadTestOverCapError,
	LoadTestPurgeBlockedError,
	OpsAgentTokenInvalidError,
	OpsBackupInProgressError,
	OpsBackupNotConfiguredError,
	OpsBackupNotFoundError,
	OpsBackupNotReadyError,
	OpsBackupStepUpRequiredError,
	OpsInstanceNotFoundError,
	OpsQueueJobNotFoundError,
	OpsServerNameTakenError,
	OpsServerNotFoundError,
	StatusIncidentNotFoundError,
	StatusIncidentResolvedError,
} from "../errors/operations.errors";

const REQUESTED_VUS = 900;
const VU_CAP = 500;

describe("operations domain errors", () => {
	it("each names itself, carries a catalogued code, and says what was refused", () => {
		const cases = [
			{ error: new OpsServerNotFoundError("srv-1"), code: "OPS_SERVER_NOT_FOUND", message: "Server not found", details: { serverId: "srv-1" } },
			{ error: new OpsServerNameTakenError("web-1"), code: "OPS_SERVER_NAME_TAKEN", message: 'A server named "web-1" is already registered', details: { name: "web-1" } },
			{
				error: new OpsAgentTokenInvalidError(),
				code: "OPS_AGENT_TOKEN_INVALID",
				message: "The server agent's token is not valid. Rotate the token in the operations console and update the agent.",
				details: {},
			},
			{ error: new OpsInstanceNotFoundError("inst-1"), code: "OPS_INSTANCE_NOT_FOUND", message: "Instance not found", details: { instanceId: "inst-1" } },
			{ error: new OpsBackupNotFoundError("bk-1"), code: "OPS_BACKUP_NOT_FOUND", message: "Backup not found", details: { backupId: "bk-1" } },
			{
				error: new OpsQueueJobNotFoundError("emails", "job-1"),
				code: "OPS_QUEUE_JOB_NOT_FOUND",
				message: "Failed job not found",
				details: { queueName: "emails", jobId: "job-1" },
			},
			{ error: new OpsBackupNotReadyError("bk-2"), code: "OPS_BACKUP_NOT_READY", message: "This backup has not finished yet", details: { backupId: "bk-2" } },
			{ error: new OpsBackupInProgressError(), code: "OPS_BACKUP_IN_PROGRESS", message: "A backup is already queued or running. Wait for it to finish.", details: {} },
			{
				error: new OpsBackupNotConfiguredError("no bucket"),
				code: "OPS_BACKUP_NOT_CONFIGURED",
				message: "Backups are not set up on this deployment: no bucket",
				details: {},
			},
			{
				error: new OpsBackupStepUpRequiredError(),
				code: "MFA_STEP_UP_REQUIRED",
				message: "Confirm it's you with your authenticator before downloading a backup.",
				details: {},
			},
			{ error: new LoadTestingDisabledError("Load testing is off."), code: "LOAD_TEST_DISABLED", message: "Load testing is off.", details: {} },
			{
				error: new LoadTestOverCapError("vus", REQUESTED_VUS, VU_CAP),
				code: "LOAD_TEST_OVER_CAP",
				message: "vus 900 is over the cap of 500",
				details: { field: "vus", requested: REQUESTED_VUS, cap: VU_CAP },
			},
			{
				error: new LoadTestAlreadyRunningError("run-1"),
				code: "LOAD_TEST_ALREADY_RUNNING",
				message: "Another load test is queued or running. Wait for it to finish or abort it.",
				details: { runId: "run-1" },
			},
			{ error: new LoadTestNotFoundError("run-2"), code: "LOAD_TEST_NOT_FOUND", message: "Load test not found", details: { runId: "run-2" } },
			{ error: new LoadTestNotRunningError("run-3"), code: "LOAD_TEST_NOT_RUNNING", message: "This load test has already ended", details: { runId: "run-3" } },
			{
				error: new LoadTestEndpointInvalidError("POST /x"),
				code: "LOAD_TEST_ENDPOINT_INVALID",
				message: "POST /x is not a read endpoint a load test can call",
				details: { endpoint: "POST /x" },
			},
			{ error: new LoadTestPurgeBlockedError(), code: "LOAD_TEST_PURGE_BLOCKED", message: "Wait for the running load test to finish before purging its data.", details: {} },
			{ error: new StatusIncidentNotFoundError("inc-1"), code: "STATUS_INCIDENT_NOT_FOUND", message: "Incident not found", details: { incidentId: "inc-1" } },
			{
				error: new StatusIncidentResolvedError("inc-2"),
				code: "STATUS_INCIDENT_RESOLVED",
				message: "The incident is resolved; open a new one if it happens again",
				details: { incidentId: "inc-2" },
			},
		];

		for (const { error, code, message, details } of cases) {
			expect(error.name).toBe(error.constructor.name);
			expect(DomainErrorCodeSchema.parse(error.code)).toBe(code);
			expect(error.message).toEqual(message);
			expect(error.details).toStrictEqual(details);
		}
	});
});
