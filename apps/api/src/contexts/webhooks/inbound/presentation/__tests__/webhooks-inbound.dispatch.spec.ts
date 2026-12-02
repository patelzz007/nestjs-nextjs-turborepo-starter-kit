import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, sent } from "../../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../../platform/application/actor-context";
import { PruneReceivedWebhooksCommand } from "../../application/commands/prune-received-webhooks/prune-received-webhooks.command";
import { WEBHOOKS_INBOUND_RECORD_OPERATION } from "../../application/ports/webhooks-inbound.tokens";
import { ReceivedWebhooksController } from "../http/received-webhooks.controller";
import { ReceivedWebhookRetentionCron } from "../jobs/received-webhook-retention.cron";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the service's concern). */
const ACTOR = { kind: "user", userId: "user-1" };

describeRoutes(ReceivedWebhooksController, "controller", [
	{ handler: "list", args: [ACTOR, { page: 1 }], calls: "list", with: [ACTOR, { page: 1 }] },
	{ handler: "get", args: [ACTOR, { receivedWebhookId: "received-1" }], calls: "get", with: [ACTOR, { receivedWebhookId: "received-1" }] },
]);

const PRUNE = sent(PruneReceivedWebhooksCommand, {
	actor: systemActor(WEBHOOKS_INBOUND_RECORD_OPERATION, "cron", null, "Prune received webhooks past their retention", null),
});

describe("ReceivedWebhookRetentionCron", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[6, true],
		[0, false],
	])("dispatches the prune and, after pruning %i webhooks, logs %s", async (pruned: number, logs: boolean) => {
		const mounted = await mountWithRecorder(ReceivedWebhookRetentionCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", pruned);

		await mounted.instance.prune();

		expect(mounted.recorder.calls).toEqual([{ method: "dispatch", args: [PRUNE, { kind: "cron", name: "ReceivedWebhookRetentionCron.prune" }] }]);
		expect(log.mock.calls.length > 0).toBe(logs);
		await mounted.close();
	});
});
