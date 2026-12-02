import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, sent } from "../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../platform/application/actor-context";
import { PruneDocsSyncRunsCommand } from "../../application/commands/prune-docs-sync-runs/prune-docs-sync-runs.command";
import { ReceiveNotionWebhookCommand } from "../../application/commands/receive-notion-webhook/receive-notion-webhook.command";
import { RecordDocsSyncRunCommand } from "../../application/commands/record-docs-sync-run/record-docs-sync-run.command";
import { RevealDocsWebhookHandshakeCommand } from "../../application/commands/reveal-docs-webhook-handshake/reveal-docs-webhook-handshake.command";
import { StartDocsSyncCommand } from "../../application/commands/start-docs-sync/start-docs-sync.command";
import { DOCS_PUBLISHING_RECORD_OPERATION } from "../../application/ports/docs-publishing.ports";
import { GetDocsSyncOverviewQuery, GetDocsSyncRunQuery, ListDocsSyncRunsQuery } from "../../application/queries/docs-sync.queries";
import { DocsPublishingAdminController } from "../http/docs-publishing-admin.controller";
import { DocsSyncReportController } from "../http/docs-sync-report.controller";
import { NotionWebhookController } from "../http/notion-webhook.controller";
import { DocsSyncRunRetentionCron } from "../jobs/docs-sync-run-retention.cron";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const RUN = { runId: "run-1" };
const REPORT = { status: "succeeded", pages: 12 };

describeRoutes(DocsPublishingAdminController, "controller", [
	{ handler: "overview", args: [ACTOR], calls: "execute", with: [sent(GetDocsSyncOverviewQuery, { actor: ACTOR })] },
	{ handler: "runs", args: [ACTOR, { page: 1 }], calls: "execute", with: [sent(ListDocsSyncRunsQuery, { actor: ACTOR, input: { page: 1 } })] },
	{ handler: "run", args: [ACTOR, RUN], calls: "execute", with: [sent(GetDocsSyncRunQuery, { actor: ACTOR, input: RUN })] },
	{ handler: "startSync", args: [ACTOR, { full: true }], calls: "execute", with: [sent(StartDocsSyncCommand, { actor: ACTOR, input: { full: true } })] },
	{ handler: "revealHandshake", args: [ACTOR], calls: "execute", with: [sent(RevealDocsWebhookHandshakeCommand, { actor: ACTOR })] },
]);

describeRoutes(DocsSyncReportController, "controller", [
	{ handler: "report", args: ["Bearer sync-token", REPORT], calls: "execute", with: [sent(RecordDocsSyncRunCommand, { token: "sync-token", report: REPORT })] },
	{ handler: "report", args: [undefined, REPORT], calls: "execute", with: [sent(RecordDocsSyncRunCommand, { token: null, report: REPORT })] },
	{ handler: "report", args: ["Basic c3luYw==", REPORT], calls: "execute", with: [sent(RecordDocsSyncRunCommand, { token: null, report: REPORT })] },
]);

/** A signed Notion delivery as Fastify hands it over: the raw bytes, and header names in any case. */
const DELIVERY = { rawBody: Buffer.from('{"type":"page.content_updated"}'), headers: { "X-Notion-Signature": "sha256=abc" } };

describeRoutes(NotionWebhookController, "controller", [
	{
		handler: "receive",
		args: [ACTOR, DELIVERY],
		calls: "execute",
		with: [sent(ReceiveNotionWebhookCommand, { actor: ACTOR, request: { rawBody: DELIVERY.rawBody, headers: { "x-notion-signature": "sha256=abc" } } })],
		answer: "dispatched",
		replies: { received: true, outcome: "dispatched" },
	},
]);

const PRUNE = sent(PruneDocsSyncRunsCommand, { actor: systemActor(DOCS_PUBLISHING_RECORD_OPERATION, "cron", null, "Prune docs sync runs past their retention", null) });

describeRoutes(DocsSyncRunRetentionCron, "provider", [
	{ handler: "prune", args: [], calls: "dispatch", with: [PRUNE, { kind: "cron", name: "DocsSyncRunRetentionCron.prune" }], answer: 0, replies: undefined },
]);

describe("DocsSyncRunRetentionCron logging", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[3, true],
		[0, false],
	])("after pruning %i runs, logs %s", async (pruned: number, logs: boolean) => {
		const mounted = await mountWithRecorder(DocsSyncRunRetentionCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", pruned);

		await mounted.instance.prune();

		expect(log.mock.calls.length > 0).toBe(logs);
		await mounted.close();
	});
});
