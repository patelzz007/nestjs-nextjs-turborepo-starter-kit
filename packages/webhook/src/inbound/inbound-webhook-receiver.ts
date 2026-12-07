// verify → claim → hand over → record: the single application path of every inbound webhook. The order is the
// security argument:
//
// 1. No key configured → logged NOT_CONFIGURED, the route's 503 thrown (the provider retries later).
// 2. The signature is checked before anything in the body is read. Missing / invalid → logged with NO
//    delivery id (an unsigned request can never claim, and so never block, a real delivery), the route's
//    own 401/403 thrown.
// 3. The verified delivery is claimed by (provider, delivery id) in one INSERT … ON CONFLICT: a delivery
//    already answered is a redelivery (the route answers its usual 2xx, nothing is processed); one being
//    processed by another request right now answers 409 so the provider retries (a 2xx could lose it if
//    that other attempt then fails); one that FAILED or was REJECTED, or whose claim went stale, is
//    processed again.
// 4. The owning module's handler runs in its own system operation and transaction; its answer (or the
//    status its error is answered with) is recorded on the row.
//
// The hand-over is at-least-once: a process that dies between the owner's commit and step 4 leaves a
// PROCESSING claim that a redelivery takes over after the lease, so every owner's handler must be idempotent
// on its own effect.

import { createHash } from "node:crypto";

import { caughtErrorLogFields, ConflictError, HTTP_SERVER_ERROR_MIN_STATUS, type ActorContext, type CaughtErrorLogFields, type Clock } from "@kit/core";
import { CaughtValueSchema, caughtValueError } from "@kit/core/contracts";

import type { InboundWebhookReceiverPort, ReceiveWebhookInput, WebhookReception } from "./inbound-webhook-receiver.port";
import { keptHeaders } from "./kept-headers";
import type { CompletedWebhookOutcome, DeliveryCompletion, ReceivedWebhookFacts, ReceivedWebhookStorePort, RefusedWebhookRecord } from "./received-webhook-store.port";
import type { WebhookFailureReaderPort } from "./webhook-failure-reader.port";

/**
 * How long a PROCESSING claim holds its delivery. Every owner's handler is one short transaction, so a
 * claim this old belongs to a request that died; the next redelivery takes it over.
 */
export const RECEIVED_WEBHOOK_CLAIM_LEASE_MS = 300_000;

/**
 * What a provider retrying a delivery that is being processed right now is answered (409: retry later).
 *
 * **How to use:** `throw deliveryInProgress()`.
 * **Where to use:** the receiver, when a claim is in flight; tests asserting that answer.
 * **Design:** error factory (one message for every route).
 */
export function deliveryInProgress(): ConflictError {
	return new ConflictError({ message: "This webhook delivery is being processed; retry it later." });
}

const NOT_CONFIGURED_SUMMARY = "No key for this provider is configured on this server";

/** A refusal whose log row could not be written (the refusal still stands). */
export interface RefusalNotLoggedLine extends CaughtErrorLogFields {
	readonly event: "webhooks.inbound.refusal_not_logged";
	readonly provider: string;
	readonly verification: RefusedWebhookRecord["verification"];
}

/** A claimed delivery's end that could not be recorded (the owner's work is committed). */
export interface OutcomeNotLoggedLine extends CaughtErrorLogFields {
	readonly event: "webhooks.inbound.outcome_not_logged";
	readonly receivedWebhookId: string;
	readonly outcome: CompletedWebhookOutcome;
}

/** Where the receiver reports (a NestJS `Logger` fits). */
export interface InboundWebhookLog {
	error(line: RefusalNotLoggedLine | OutcomeNotLoggedLine): void;
}

export interface InboundWebhookReceiverDeps<TProvider extends string> {
	readonly store: ReceivedWebhookStorePort<TProvider>;
	readonly failures: WebhookFailureReaderPort;
	readonly clock: Clock;
	/** The request headers the log keeps (an allowlist: start from `STANDARD_KEPT_WEBHOOK_HEADERS`). */
	readonly keptHeaders: readonly string[];
	readonly log: InboundWebhookLog;
}

/**
 * The request's correlation id (its HTTP audit row); null for an actor with no request.
 *
 * **Design:** private pure helper.
 */
function correlationIdOf(actor: ActorContext): string | null {
	return actor.kind === "system" ? null : actor.request.requestId;
}

/**
 * The single application path of every inbound webhook: verify → claim → hand over → record (see the file header).
 *
 * **How to use:** `await receiver.receive({ request, actor, profile, verifier, handle, successStatus, notConfigured, rejected })`.
 * **Where to use:** every provider's webhook controller, through `InboundWebhookReceiverPort`.
 * **Design:** application service behind a port (controllers depend on the abstraction); the order of steps is the
 * security argument; logging failures never change the answer.
 */
export class InboundWebhookReceiver<TProvider extends string = string> implements InboundWebhookReceiverPort<TProvider> {
	private readonly _deps: InboundWebhookReceiverDeps<TProvider>;

	/**
	 * Holds the store, failure reader, clock, kept-header allowlist and log.
	 *
	 * **How to use:** `new InboundWebhookReceiver({ store, failures, clock, keptHeaders: STANDARD_KEPT_WEBHOOK_HEADERS, log })`.
	 * **Where to use:** the product's composition root.
	 * **Design:** constructor injection (Dependency Inversion).
	 */
	public constructor(deps: InboundWebhookReceiverDeps<TProvider>) {
		this._deps = deps;
	}

	/**
	 * Verifies, claims, hands over and records one inbound delivery; throws the route's own refusal or conflict.
	 *
	 * **How to use:** `const reception = await receiver.receive(input); if (reception.kind === "duplicate") return ok()`.
	 * **Where to use:** a provider's webhook controller.
	 * **Design:** Template Method-like fixed pipeline; the provider's variation (profile, verifier, handler) is injected per call (Strategy).
	 */
	public async receive<TResult>(input: ReceiveWebhookInput<TResult, TProvider>): Promise<WebhookReception<TResult>> {
		const facts = this.factsOf(input);
		if (input.verifier === null) {
			throw await this.refuse(facts, "NOT_CONFIGURED", NOT_CONFIGURED_SUMMARY, input.notConfigured());
		}
		const check = input.verifier.verify(input.request);
		if (check.verdict !== "VALID") {
			throw await this.refuse(facts, check.verdict, check.reason, input.rejected(check));
		}
		const envelope = input.profile.envelopeOf(input.request);
		const claim = await this._deps.store.claim({
			...facts,
			providerDeliveryId: envelope.deliveryId,
			eventType: envelope.eventType,
			staleClaimBefore: facts.receivedAt - RECEIVED_WEBHOOK_CLAIM_LEASE_MS,
		});
		if (claim.kind === "in_flight") {
			throw deliveryInProgress();
		}
		if (claim.kind === "duplicate") {
			return { kind: "duplicate" };
		}
		try {
			const handling = await input.handle(envelope);
			await this.complete({
				id: claim.id,
				outcome: handling.outcome,
				httpStatus: input.successStatus,
				eventType: handling.eventType ?? null,
				errorSummary: null,
				completedAt: this._deps.clock.now(),
			});
			return { kind: "handled", ...handling };
		} catch (error) {
			const thrown: Error = caughtValueError(CaughtValueSchema.safeParse(error).data);
			const failure = this._deps.failures.read(thrown);
			const outcome: CompletedWebhookOutcome = failure.httpStatus >= HTTP_SERVER_ERROR_MIN_STATUS ? "FAILED" : "REJECTED";
			await this.complete({ id: claim.id, outcome, httpStatus: failure.httpStatus, eventType: null, errorSummary: failure.summary, completedAt: this._deps.clock.now() });
			throw thrown;
		}
	}

	/**
	 * What is known about the request before its body is trusted: provider, payload hash and size, kept headers, correlation id, time.
	 *
	 * **Design:** private step (reads nothing unverified from the body).
	 */
	private factsOf<TResult>(input: ReceiveWebhookInput<TResult, TProvider>): ReceivedWebhookFacts<TProvider> {
		const { rawBody, headers } = input.request;
		return {
			provider: input.profile.provider,
			payloadSha256: createHash("sha256").update(rawBody).digest("hex"),
			payloadBytes: rawBody.length,
			headers: keptHeaders(headers, this._deps.keptHeaders),
			correlationId: correlationIdOf(input.actor),
			receivedAt: this._deps.clock.now(),
		};
	}

	/**
	 * Logs a refused request and answers the error its route throws.
	 *
	 * **Design:** private step (a lost log row never changes the refusal).
	 */
	private async refuse(facts: ReceivedWebhookFacts<TProvider>, verification: RefusedWebhookRecord["verification"], reason: string, answer: Error): Promise<Error> {
		const record: RefusedWebhookRecord<TProvider> = { ...facts, verification, httpStatus: this._deps.failures.read(answer).httpStatus, errorSummary: reason };
		try {
			await this._deps.store.recordRefused(record);
		} catch (error) {
			// The refusal stands whether or not it was logged: a lost log row must not turn a 401/403/503 into a 500.
			this._deps.log.error({
				event: "webhooks.inbound.refusal_not_logged",
				provider: facts.provider,
				verification,
				...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data),
			});
		}
		return answer;
	}

	/**
	 * Records a claimed delivery's end. The owner's work is already committed, so a lost write is logged,
	 * not thrown: rethrowing would make the provider redeliver work that is done (the stale claim is
	 * taken over by a redelivery and the owner's idempotent handler answers it again).
	 *
	 * **Design:** private step (log, don't throw, after the owner committed).
	 */
	private async complete(completion: DeliveryCompletion): Promise<void> {
		try {
			await this._deps.store.complete(completion);
		} catch (error) {
			this._deps.log.error({
				event: "webhooks.inbound.outcome_not_logged",
				receivedWebhookId: completion.id,
				outcome: completion.outcome,
				...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data),
			});
		}
	}
}
