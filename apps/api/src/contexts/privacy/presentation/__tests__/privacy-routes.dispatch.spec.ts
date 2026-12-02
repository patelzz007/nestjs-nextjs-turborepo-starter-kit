import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { callHandler, describeRoutes, mountWithRecorder, sent } from "../../../../../e2e/support/controller-harness";
import { RecordingReply } from "../../../../../e2e/support/fake-reply";
import { testRequest } from "../../../../../e2e/support/http-execution-context";
import { systemActor } from "../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import { CompleteDueErasuresCommand } from "../../application/commands/complete-due-erasures/complete-due-erasures.command";
import { ExportPersonalDataQuery } from "../../application/queries/export-personal-data/export-personal-data.query";
import { AccountErasureController } from "../http/account-erasure.controller";
import { AdminAccountErasureController } from "../http/admin-account-erasure.controller";
import { PersonalDataController } from "../http/personal-data.controller";
import { AccountErasureCron } from "../jobs/account-erasure.cron";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the service's concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const ERASURE = { status: "SCHEDULED" };
const USER = { userId: "user-2" };

describeRoutes(AccountErasureController, "controller", [
	{ handler: "status", args: [ACTOR], calls: "ownStatus", with: [ACTOR], answer: ERASURE, replies: { erasure: ERASURE } },
	{ handler: "requestOwn", args: [ACTOR, { password: "correct horse" }], calls: "requestOwn", with: [ACTOR, "correct horse"] },
	{ handler: "cancelOwn", args: [ACTOR], calls: "cancelOwn", with: [ACTOR] },
]);

describeRoutes(AdminAccountErasureController, "controller", [
	{ handler: "status", args: [ACTOR, USER], calls: "statusOf", with: [ACTOR, "user-2"], answer: null, replies: { erasure: null } },
	{ handler: "request", args: [ACTOR, USER, { reason: "Customer asked by email" }], calls: "requestBySupport", with: [ACTOR, "user-2", "Customer asked by email"] },
	{ handler: "cancel", args: [ACTOR, USER], calls: "cancelBySupport", with: [ACTOR, "user-2"] },
]);

describe("PersonalDataController.dataExport", () => {
	it("sends the caller's data as an uncached, unsniffable attachment, with its name encoded for any browser", async () => {
		const mounted = await mountWithRecorder(PersonalDataController, "controller");
		const request = testRequest();
		const reply = new RecordingReply();
		const body = Buffer.from("{}");
		mounted.recorder.answer("execute", { contentType: "application/zip", fileName: "my data.zip", body });

		await callHandler(mounted.instance, "dataExport", [ACTOR, request, reply]);

		expect(mounted.recorder.calls).toEqual([{ method: "execute", args: [sent(ExportPersonalDataQuery, { actor: ACTOR, request })] }]);
		expect(Object.fromEntries(reply.headers)).toEqual({
			"Content-Type": "application/zip",
			"Content-Disposition": `attachment; filename="my data.zip"; filename*=UTF-8''my%20data.zip`,
			"Cache-Control": "private, no-store, max-age=0",
			Pragma: "no-cache",
			"X-Content-Type-Options": "nosniff",
		});
		expect(reply.sentBody).toBe(body);
		await mounted.close();
	});
});

const COMPLETE = sent(CompleteDueErasuresCommand, { actor: systemActor(ACCOUNT_ERASE_OPERATION, "cron", null, "Carry out account erasures past their grace period", null) });

describe("AccountErasureCron", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[{ completed: 1, failed: 0, blocked: 0 }, true],
		[{ completed: 0, failed: 1, blocked: 0 }, true],
		[{ completed: 0, failed: 0, blocked: 2 }, true],
		[{ completed: 0, failed: 0, blocked: 0 }, false],
	])("dispatches the due erasures and, after a run of %j, logs %s", async (run: object, logs: boolean) => {
		const mounted = await mountWithRecorder(AccountErasureCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", run);

		await mounted.instance.run();

		expect(mounted.recorder.calls).toEqual([{ method: "dispatch", args: [COMPLETE, { kind: "cron", name: "account-erasure" }] }]);
		expect(log.mock.calls).toEqual(logs ? [[{ event: "privacy.erasure.run", ...run }]] : []);
		await mounted.close();
	});
});
