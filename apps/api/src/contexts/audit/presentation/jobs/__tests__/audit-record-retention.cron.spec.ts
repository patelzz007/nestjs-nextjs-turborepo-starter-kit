import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SystemCommandOrigin } from "@kit/core";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import type { SystemCommand, SystemCommandDispatcher } from "../../../../../platform/application/system-command-dispatcher";
import { PurgeExpiredAuditRecordsCommand } from "../../../application/commands/purge-expired-audit-records/purge-expired-audit-records.command";
import { AUDIT_RECORD_RETENTION_OPERATION, type AuditRetentionRunRecord } from "../../../application/ports/audit-retention.port";
import type { AuditRetentionService } from "../../../application/services/audit-retention.service";
import { AuditRecordRetentionCron } from "../audit-record-retention.cron";

const CRON_ACTOR = systemActor(AUDIT_RECORD_RETENTION_OPERATION, "cron", null, "Remove audit records past the ten-year retention", null);

const TWO_TABLES: readonly AuditRetentionRunRecord[] = [
	{ target: "AUDIT_LOG", cutoff: 1, dryRun: false, deletedCount: 3, heldBackCount: 0, startedAt: 2, finishedAt: 3, outcome: "COMPLETED", failureReason: null },
	{ target: "DATA_CHANGE_LOG", cutoff: 1, dryRun: false, deletedCount: 0, heldBackCount: 0, startedAt: 2, finishedAt: 3, outcome: "COMPLETED", failureReason: null },
];

/** Runs the work it is given, recording what it was asked to audit. */
class RecordingDispatcher implements Pick<SystemCommandDispatcher, "run"> {
	public readonly runs: { readonly command: SystemCommand; readonly origin: SystemCommandOrigin }[] = [];

	public run<TResult>(command: SystemCommand, origin: SystemCommandOrigin, work: () => Promise<TResult>): Promise<TResult> {
		this.runs.push({ command, origin });
		return work();
	}
}

describe("AuditRecordRetentionCron", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each<[string, readonly AuditRetentionRunRecord[]]>([
		["two tables", TWO_TABLES],
		["no table", []],
	])("purges for real (never a dry run) as an audited system command and logs one line per table: %s", async (_case, runs) => {
		const dispatcher = new RecordingDispatcher();
		const asked: { readonly actor: ActorContext; readonly dryRun: boolean }[] = [];
		const retention: Pick<AuditRetentionService, "purgeExpired"> = {
			purgeExpired: (actor: ActorContext, dryRun: boolean): Promise<readonly AuditRetentionRunRecord[]> => {
				asked.push({ actor, dryRun });
				return Promise.resolve(runs);
			},
		};
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);

		await new AuditRecordRetentionCron(dispatcher, retention).purge();

		expect(dispatcher.runs).toStrictEqual([{ command: new PurgeExpiredAuditRecordsCommand(CRON_ACTOR, false), origin: { kind: "cron", name: "audit-record-retention" } }]);
		expect(asked).toStrictEqual([{ actor: CRON_ACTOR, dryRun: false }]);
		expect(log.mock.calls).toEqual(runs.map((run) => [{ event: "audit.retention.run", ...run }]));
	});
});
