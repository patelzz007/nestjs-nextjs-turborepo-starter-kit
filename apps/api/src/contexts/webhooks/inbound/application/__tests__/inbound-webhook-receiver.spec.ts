import { createHash } from "node:crypto";

import { epochMs, type CaughtValue, type EpochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import type { Clock } from "../../../../../platform/application/clock.port";
import { AppError, AuthenticationError, ConflictError, DependencyUnavailableError, ValidationError } from "../../../../../platform/application/errors/app-error";
import type { InboundWebhookEnvelope, InboundWebhookProfile } from "../../domain/deliveries/inbound-webhook-profile";
import { inboundWebhookRequest, type InboundWebhookRequest } from "../../domain/inbound-webhook-request";
import { VALID_SIGNATURE, invalidSignature, missingSignature, type SignatureCheck, type WebhookSignatureVerifier } from "../../domain/signature-check";
import type { InboundWebhookHandling, ReceiveWebhookInput } from "../ports/inbound-webhook-receiver.port";
import type { DeliveryClaim, DeliveryClaimRequest, DeliveryCompletion, ReceivedWebhookStorePort, RefusedWebhookRecord } from "../ports/received-webhook-store.port";
import { PruneReceivedWebhooksCommand } from "../commands/prune-received-webhooks/prune-received-webhooks.command";
import { PruneReceivedWebhooksHandler } from "../commands/prune-received-webhooks/prune-received-webhooks.handler";
import type { WebhookFailure, WebhookFailureReaderPort } from "../ports/webhook-failure-reader.port";
import { InboundWebhookReceiver, RECEIVED_WEBHOOK_CLAIM_LEASE_MS, deliveryInProgress } from "../services/inbound-webhook-receiver";

const NOW: EpochMs = epochMs(1_800_000_000_000);
const BODY = '{"ok":true}';
const SUCCESS_STATUS = 202;
const SERVER_ERROR_STATUS = 500;
const CLAIM_ID = "received-1";
const MS_PER_DAY = 86_400_000;

const USER_ACTOR: ActorContext = {
	kind: "user",
	userId: "user-1",
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-7", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};

/** The received-webhook log in memory; a test scripts the claim answer and can make a write fail. */
class RecordingWebhookStore implements ReceivedWebhookStorePort {
	public readonly refused: RefusedWebhookRecord[] = [];
	public readonly claims: DeliveryClaimRequest[] = [];
	public readonly completions: DeliveryCompletion[] = [];
	public claimAnswer: DeliveryClaim = { kind: "claimed", id: CLAIM_ID };
	public refusalFailure: Error | null = null;
	public completionFailure: Error | null = null;

	public recordRefused(record: RefusedWebhookRecord): Promise<void> {
		if (this.refusalFailure !== null) {
			return Promise.reject(this.refusalFailure);
		}
		this.refused.push(record);
		return Promise.resolve();
	}

	public claim(request: DeliveryClaimRequest): Promise<DeliveryClaim> {
		this.claims.push(request);
		return Promise.resolve(this.claimAnswer);
	}

	public complete(completion: DeliveryCompletion): Promise<void> {
		if (this.completionFailure !== null) {
			return Promise.reject(this.completionFailure);
		}
		this.completions.push(completion);
		return Promise.resolve();
	}

	public readonly prunedBefore: number[] = [];

	public prune(beforeMs: number): Promise<number> {
		this.prunedBefore.push(beforeMs);
		return Promise.resolve(this.prunedBefore.length);
	}
}

/** Reads an error as the global filter answers it: an AppError's own status, anything else a 500. */
class AppErrorFailureReader implements WebhookFailureReaderPort {
	public read(error: CaughtValue): WebhookFailure {
		return error instanceof AppError
			? { httpStatus: error.httpStatus, summary: `${error.code}: ${error.message}` }
			: { httpStatus: SERVER_ERROR_STATUS, summary: "INTERNAL_ERROR" };
	}
}

class FixedClock implements Clock {
	public now(): EpochMs {
		return NOW;
	}
}

class ScriptedVerifier implements WebhookSignatureVerifier {
	public constructor(private readonly check: SignatureCheck) {}

	public verify(): SignatureCheck {
		return this.check;
	}
}

const PROFILE: InboundWebhookProfile = {
	provider: "GITHUB",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => ({ deliveryId: request.headers["x-github-delivery"] ?? null, eventType: "push" }),
};

let store: RecordingWebhookStore;
let receiver: InboundWebhookReceiver;
let handled: InboundWebhookEnvelope[];

beforeEach(() => {
	store = new RecordingWebhookStore();
	receiver = new InboundWebhookReceiver(store, new AppErrorFailureReader(), new FixedClock());
	handled = [];
});

/** One delivery through the receiver, with the route's answers and a handler that records what it was handed. */
function input(overrides: Partial<ReceiveWebhookInput<string>> = {}): ReceiveWebhookInput<string> {
	return {
		actor: USER_ACTOR,
		profile: PROFILE,
		request: inboundWebhookRequest(Buffer.from(BODY), { "x-github-delivery": "delivery-1", "x-github-event": "push" }),
		verifier: new ScriptedVerifier(VALID_SIGNATURE),
		successStatus: SUCCESS_STATUS,
		notConfigured: (): Error => new DependencyUnavailableError({ message: "not configured" }),
		rejected: (): Error => new AuthenticationError({ message: "bad signature" }),
		handle: (envelope: InboundWebhookEnvelope): Promise<InboundWebhookHandling<string>> => {
			handled.push(envelope);
			return Promise.resolve({ outcome: "RECORDED", result: "applied" });
		},
		...overrides,
	};
}

describe("InboundWebhookReceiver", () => {
	it("claims a verified delivery, hands it over, and records its outcome with the route's status", async () => {
		await expect(receiver.receive(input())).resolves.toEqual({ kind: "handled", outcome: "RECORDED", result: "applied" });

		expect(handled).toEqual([{ deliveryId: "delivery-1", eventType: "push" }]);
		// The stored headers keep every header received; these name the delivery.
		expect(store.claims).toMatchObject([
			{
				provider: "GITHUB",
				payloadSha256: createHash("sha256").update(BODY).digest("hex"),
				payloadBytes: BODY.length,
				headers: { "x-github-delivery": "delivery-1" },
				correlationId: "req-7",
				receivedAt: NOW,
				providerDeliveryId: "delivery-1",
				eventType: "push",
				staleClaimBefore: NOW - RECEIVED_WEBHOOK_CLAIM_LEASE_MS,
			},
		]);
		expect(store.completions).toEqual([{ id: CLAIM_ID, outcome: "RECORDED", httpStatus: SUCCESS_STATUS, eventType: null, errorSummary: null, completedAt: NOW }]);
	});

	it("records the owner's own name for the event, and no correlation id for system work", async () => {
		await receiver.receive(
			input({
				actor: systemActor("webhooks.inbound.record", "job", null, "replay", null),
				handle: (): Promise<InboundWebhookHandling<string>> => Promise.resolve({ outcome: "IGNORED", result: "nothing", eventType: "ping" }),
			}),
		);

		expect(store.claims.map((claim) => claim.correlationId)).toEqual([null]);
		expect(store.completions.map((completion) => completion.eventType)).toEqual(["ping"]);
	});

	it("logs a server without a key as NOT_CONFIGURED and throws the route's answer, claiming nothing", async () => {
		await expect(receiver.receive(input({ verifier: null }))).rejects.toBeInstanceOf(DependencyUnavailableError);

		expect(store.refused).toEqual([
			expect.objectContaining({ verification: "NOT_CONFIGURED", httpStatus: 503, errorSummary: "No key for this provider is configured on this server" }),
		]);
		expect(store.claims).toEqual([]);
	});

	it("logs a missing or invalid signature with its reason and throws the route's answer, never reading the body", async () => {
		await expect(receiver.receive(input({ verifier: new ScriptedVerifier(missingSignature("no header")) }))).rejects.toBeInstanceOf(AuthenticationError);
		await expect(receiver.receive(input({ verifier: new ScriptedVerifier(invalidSignature("mismatch")) }))).rejects.toBeInstanceOf(AuthenticationError);

		expect(store.refused.map((record) => [record.verification, record.httpStatus, record.errorSummary])).toEqual([
			["MISSING", 401, "no header"],
			["INVALID", 401, "mismatch"],
		]);
		expect(handled).toEqual([]);
	});

	it("still refuses when the refusal could not be logged", async () => {
		store.refusalFailure = new Error("log down");

		await expect(receiver.receive(input({ verifier: null }))).rejects.toBeInstanceOf(DependencyUnavailableError);
	});

	it("answers a redelivery as a duplicate and a delivery in flight with a retryable conflict, handing over neither", async () => {
		store.claimAnswer = { kind: "duplicate", id: CLAIM_ID };
		await expect(receiver.receive(input())).resolves.toEqual({ kind: "duplicate" });

		store.claimAnswer = { kind: "in_flight", id: CLAIM_ID };
		await expect(receiver.receive(input())).rejects.toBeInstanceOf(ConflictError);

		expect(handled).toEqual([]);
		expect(deliveryInProgress().httpStatus).toBe(409);
	});

	it("records a handler's 4xx as REJECTED and anything else as FAILED, rethrowing both", async () => {
		const refused = new ValidationError({ message: "unknown event" });
		await expect(receiver.receive(input({ handle: (): Promise<InboundWebhookHandling<string>> => Promise.reject(refused) }))).rejects.toBe(refused);

		const crashed = new Error("database down");
		await expect(receiver.receive(input({ handle: (): Promise<InboundWebhookHandling<string>> => Promise.reject(crashed) }))).rejects.toBe(crashed);

		expect(store.completions.map((completion) => [completion.outcome, completion.httpStatus, completion.errorSummary])).toEqual([
			["REJECTED", 400, "VALIDATION_ERROR: unknown event"],
			["FAILED", SERVER_ERROR_STATUS, "INTERNAL_ERROR"],
		]);
	});

	it("answers the owner's result even when its outcome could not be recorded", async () => {
		store.completionFailure = new Error("log down");

		await expect(receiver.receive(input())).resolves.toMatchObject({ kind: "handled", result: "applied" });
	});
});

describe("PruneReceivedWebhooksHandler", () => {
	it("deletes what was last received longer ago than the retention, answering how many", async () => {
		const retentionDays = 14;
		const handler = new PruneReceivedWebhooksHandler(store, retentionDays, new FixedClock());

		await expect(handler.execute(new PruneReceivedWebhooksCommand(systemActor("webhooks.inbound.record", "cron", null, "prune", null)))).resolves.toBe(1);
		expect(store.prunedBefore).toEqual([NOW - retentionDays * MS_PER_DAY]);
	});
});
