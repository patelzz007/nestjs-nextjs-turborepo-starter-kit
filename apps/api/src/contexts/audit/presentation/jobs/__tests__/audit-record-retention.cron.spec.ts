import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mountWithRecorder, sent } from "../../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../../platform/application/actor-context";
import { PurgeExpiredAuditRecordsCommand } from "../../../application/commands/purge-expired-audit-records/purge-expired-audit-records.command";
import { AUDIT_RECORD_RETENTION_OPERATION } from "../../../application/ports/audit-retention.port";
import { AuditRecordRetentionCron } from "../audit-record-retention.cron";

const PURGE = sent(PurgeExpiredAuditRecordsCommand, {
	actor: systemActor(AUDIT_RECORD_RETENTION_OPERATION, "cron", null, "Remove audit records past the ten-year retention", null),
	dryRun: false,
});

describe("AuditRecordRetentionCron", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[
			"two tables",
			[
				{ table: "audit_log", removed: 3 },
				{ table: "data_change", removed: 0 },
			],
		],
		["no table", []],
	])("purges for real (never a dry run) and logs one line per table it ran over: %s", async (_case, runs: object[]) => {
		const mounted = await mountWithRecorder(AuditRecordRetentionCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", runs);

		await mounted.instance.purge();

		expect(mounted.recorder.calls).toEqual([{ method: "dispatch", args: [PURGE, { kind: "cron", name: "audit-record-retention" }] }]);
		expect(log.mock.calls).toEqual(runs.map((run: object) => [{ event: "audit.retention.run", ...run }]));
		await mounted.close();
	});
});
