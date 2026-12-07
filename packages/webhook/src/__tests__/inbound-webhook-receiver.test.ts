import { createHash } from "node:crypto";

import {
	inboundWebhookRequest,
	invalidSignature,
	missingSignature,
	VALID_SIGNATURE,
	type InboundWebhookRequest,
	type SignatureCheck,
	type WebhookSignatureVerifier,
} from "@kit/signature";
import { defineActorContext, type ActorContext, type Clock, AppError, AuthenticationError, ConflictError, DependencyUnavailableError, ValidationError } from "@kit/core";
import { epochMs, type CaughtValue, type EpochMs } from "@kit/core/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import type { InboundWebhookEnvelope, InboundWebhookProfile } from "../inbound/inbound-webhook-profile";
import {
	InboundWebhookReceiver,
	RECEIVED_WEBHOOK_CLAIM_LEASE_MS,
	deliveryInProgress,
	type OutcomeNotLoggedLine,
	type RefusalNotLoggedLine,
} from "../inbound/inbound-webhook-receiver";
import type { InboundWebhookHandling, ReceiveWebhookInput } from "../inbound/inbound-webhook-receiver.port";
import { STANDARD_KEPT_WEBHOOK_HEADERS } from "../inbound/kept-headers";
import type { DeliveryClaim, DeliveryClaimRequest, DeliveryCompletion, ReceivedWebhookStorePort, RefusedWebhookRecord } from "../inbound/received-webhook-store.port";
import type { WebhookFailure, WebhookFailureReaderPort } from "../inbound/webhook-failure-reader.port";

const NOW: EpochMs = epochMs(1_800_000_000_000);
const BODY = '{"ok":true}';
const SUCCESS_STATUS = 202;
const SERVER_ERROR_STATUS = 500;
const CLAIM_ID = "received-1";
const DELIVERY_HEADER = "x-github-delivery";
const EVENT_HEADER = "x-github-event";
const ACTORS = defineActorContext(z.enum(["webhooks.inbound.record"]));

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

	public prune(): Promise<number> {
		return Promise.resolve(0);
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
	public constructor(private readonly _check: SignatureCheck) {}

	public verify(): SignatureCheck {
		return this._check;
	}
}

const PROFILE: InboundWebhookProfile = {
	provider: "GITHUB",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => ({ deliveryId: request.headers[DELIVERY_HEADER] ?? null, eventType: "push" }),
};

let store: RecordingWebhookStore;
let receiver: InboundWebhookReceiver;
let handled: InboundWebhookEnvelope[];
let logged: (RefusalNotLoggedLine | OutcomeNotLoggedLine)[];

beforeEach(() => {
	store = new RecordingWebhookStore();
	logged = [];
	const log = {
		error: (line: RefusalNotLoggedLine | OutcomeNotLoggedLine): void => {
			logged.push(line);
		},
	};
	receiver = new InboundWebhookReceiver({
		store,
		failures: new AppErrorFailureReader(),
		clock: new FixedClock(),
		keptHeaders: [...STANDARD_KEPT_WEBHOOK_HEADERS, DELIVERY_HEADER],
		log,
	});
	handled = [];
});

/** One delivery through the receiver, with the route's answers and a handler that records what it was handed. */
function input(overrides: Partial<ReceiveWebhookInput<string>> = {}): ReceiveWebhookInput<string> {
	return {
		actor: USER_ACTOR,
		profile: PROFILE,
		request: inboundWebhookRequest(Buffer.from(BODY), { [DELIVERY_HEADER]: "delivery-1", [EVENT_HEADER]: "push" }),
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
		// Only the allowlisted headers are kept: the event header is not on this receiver's list.
		expect(store.claims).toMatchObject([
			{
				provider: "GITHUB",
				payloadSha256: createHash("sha256").update(BODY).digest("hex"),
				payloadBytes: BODY.length,
				headers: { [DELIVERY_HEADER]: "delivery-1" },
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
				actor: ACTORS.systemActor("webhooks.inbound.record", "job", null, "replay", null),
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

	it("still refuses when the refusal could not be logged, and says so", async () => {
		store.refusalFailure = new Error("log down");

		await expect(receiver.receive(input({ verifier: null }))).rejects.toBeInstanceOf(DependencyUnavailableError);
		expect(logged).toMatchObject([{ event: "webhooks.inbound.refusal_not_logged", provider: "GITHUB", verification: "NOT_CONFIGURED", error: "log down" }]);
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
		expect(logged).toMatchObject([{ event: "webhooks.inbound.outcome_not_logged", receivedWebhookId: CLAIM_ID, outcome: "RECORDED", error: "log down" }]);
	});
});
