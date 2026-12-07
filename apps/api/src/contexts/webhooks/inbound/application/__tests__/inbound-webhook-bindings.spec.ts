import { inboundWebhookRequest } from "@kit/signature";
import { epochMs, type EpochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { systemActor } from "../../../../../platform/application/actor-context";
import type { Clock } from "@kit/core";
import { KEPT_WEBHOOK_HEADERS, keptHeaders } from "../../domain/kept-headers";
import { PruneReceivedWebhooksCommand } from "../commands/prune-received-webhooks/prune-received-webhooks.command";
import { PruneReceivedWebhooksHandler } from "../commands/prune-received-webhooks/prune-received-webhooks.handler";
import type { DeliveryClaim, DeliveryClaimRequest, ReceivedWebhookStorePort } from "../ports/received-webhook-store.port";
import { HttpWebhookFailureReader } from "../../infrastructure/adapters/http-webhook-failure.reader";
import { InboundWebhookReceiver } from "../services/inbound-webhook-receiver";

const NOW: EpochMs = epochMs(1_800_000_000_000);
const MS_PER_DAY = 86_400_000;
const GITHUB_EVENT = "x-github-event";
const SIGNATURE = "x-hub-signature-256";

class FixedClock implements Clock {
	public now(): EpochMs {
		return NOW;
	}
}

/** Records claims and prunes; every delivery is a redelivery. */
class RecordingStore implements ReceivedWebhookStorePort {
	public readonly claims: DeliveryClaimRequest[] = [];
	public readonly prunedBefore: number[] = [];

	public recordRefused(): Promise<void> {
		return Promise.resolve();
	}
	public claim(request: DeliveryClaimRequest): Promise<DeliveryClaim> {
		this.claims.push(request);
		return Promise.resolve({ kind: "duplicate", id: "received-1" });
	}
	public complete(): Promise<void> {
		return Promise.resolve();
	}
	public prune(beforeMs: number): Promise<number> {
		this.prunedBefore.push(beforeMs);
		return Promise.resolve(this.prunedBefore.length);
	}
}

describe("the inbound webhook bindings to @kit/webhook", () => {
	it("keeps this product's providers' headers in the log, and never a signature", async () => {
		const store = new RecordingStore();
		const receiver = new InboundWebhookReceiver(store, new HttpWebhookFailureReader(), new FixedClock());

		await receiver.receive({
			actor: systemActor("webhooks.inbound.record", "job", null, "test", null),
			profile: { provider: "GITHUB", envelopeOf: () => ({ deliveryId: "d-1", eventType: "push" }) },
			request: inboundWebhookRequest(Buffer.from("{}"), { [GITHUB_EVENT]: "push", [SIGNATURE]: "sha256=abc" }),
			verifier: { verify: () => ({ verdict: "VALID" }) },
			successStatus: 200,
			notConfigured: () => new Error("not configured"),
			rejected: () => new Error("rejected"),
			handle: () => Promise.resolve({ outcome: "RECORDED", result: null }),
		});

		expect(store.claims.map((claim) => claim.headers)).toStrictEqual([{ [GITHUB_EVENT]: "push" }]);
		expect(keptHeaders({ [SIGNATURE]: "sha256=abc" })).toStrictEqual({});
		expect(KEPT_WEBHOOK_HEADERS).toContain("i-twilio-idempotency-token");
	});

	it("prunes what was last received longer ago than the retention, answering how many", async () => {
		const store = new RecordingStore();
		const retentionDays = 14;
		const handler = new PruneReceivedWebhooksHandler(store, retentionDays, new FixedClock());

		await expect(handler.execute(new PruneReceivedWebhooksCommand(systemActor("webhooks.inbound.record", "cron", null, "prune", null)))).resolves.toBe(1);
		expect(store.prunedBefore).toEqual([NOW - retentionDays * MS_PER_DAY]);
	});
});
