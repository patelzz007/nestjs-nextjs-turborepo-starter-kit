import { caughtErrorLogFields, type ActorContext, type CaughtErrorLogFields, type Clock, type UnitOfWork } from "@kit/core";
import { CaughtValueSchema, epochMs, type EpochMs, type JsonValue } from "@kit/core/contracts";

import { nextDeliveryState, WEBHOOK_DELIVERY_RETRY_POLICY, type DeliveryRetryPolicy, type DeliveryTransition } from "./delivery-retry.policy";
import type { WebhookEndpoint } from "./webhook-endpoint.aggregate";
import type { WebhookEndpointAutoDisabled } from "./webhook.events";
import type { WebhookSecretsPort } from "./webhook-secrets.port";
import type { WebhookSenderPort } from "./webhook-sender.port";
import { signingTimestamp, webhookDeliveryHeaders } from "./webhook-signature";
import type { StoredWebhookDelivery, StoredWebhookEvent, WebhookDeliveryScope } from "./webhooks.repositories";

const MS_PER_SECOND = 1_000;
const MS_PER_DAY = 86_400_000;

/** How long one attempt holds its delivery: longer than the send deadline, so no second worker sends it meanwhile. */
export const WEBHOOK_DELIVERY_LEASE_MS = 60 * MS_PER_SECOND;
/** An event is fanned out at once after its commit; the sweeper only takes the ones still waiting after this. */
export const WEBHOOK_FAN_OUT_GRACE_MS = 30 * MS_PER_SECOND;
/** Events (and their delivery log) are kept this long, then purged. */
export const WEBHOOK_EVENT_RETENTION_MS = 30 * MS_PER_DAY;
/** Rows one sweep or one purge round takes at most. */
export const WEBHOOK_SWEEP_BATCH = 100;
/** Deliveries sent at the same time by one sweep. */
export const WEBHOOK_SEND_CONCURRENCY = 8;
/** Compare-and-set retries of an endpoint's failure count against a concurrent member change. */
const ENDPOINT_SAVE_ATTEMPTS = 3;

/** What one call to {@link WebhookDeliveryEngine.deliver} did. */
export type DeliveryRun = "sent" | "skipped" | "cancelled";

export interface SweepResult {
	readonly fannedOut: number;
	readonly attempted: number;
}

/** The system operations the engine runs as (the product's catalogue names them). */
export interface WebhookDeliveryOperations<TOperation extends string> {
	/** Fanning events out and claiming due deliveries. */
	readonly sweep: TOperation;
	/** Sending one delivery and recording it. */
	readonly deliver: TOperation;
	/** The daily purge of events past the retention window. */
	readonly retention: TOperation;
}

/** What the engine needs from the product's event catalogue. */
export interface WebhookDeliveryCatalogue<TEventType extends string> {
	/** A stored event's type, checked against the catalogue (throws on one it does not know). */
	eventType(raw: string): TEventType;
	/** The test type: its one delivery is created by the member's request, so it is never fanned out. */
	readonly testType: string;
	/** The body sent for a stored event, re-validated against the catalogue (throws when it does not describe it). */
	envelope(event: StoredWebhookEvent): JsonValue;
}

/** A delivery attempt that failed in the engine itself (logged; the sweeper picks the delivery up again). */
export interface DeliverFailedLine extends CaughtErrorLogFields {
	readonly event: "webhooks.outbound.deliver_failed";
	readonly deliveryId: string;
}

/** The endpoint's failure count lost every compare-and-set against concurrent member changes. */
export interface EndpointHealthConflictLine {
	readonly event: "webhooks.outbound.endpoint_health_conflict";
	readonly endpointId: string;
}

/** An endpoint turned itself off. */
export interface EndpointAutoDisabledLine {
	readonly event: "webhooks.outbound.endpoint_auto_disabled";
	readonly endpointId: string;
	readonly tenantId: string;
}

/** Where the engine reports (a NestJS `Logger` fits). */
export interface WebhookDeliveryLog {
	error(line: DeliverFailedLine): void;
	warn(line: EndpointHealthConflictLine | EndpointAutoDisabledLine): void;
}

export interface WebhookDeliveryEngineDeps<
	TScope extends WebhookDeliveryScope<TType, TEventType, TDraft>,
	TOperation extends string,
	TType extends string,
	TEventType extends string,
	TDraft,
> {
	readonly uow: UnitOfWork<TScope, TOperation>;
	readonly operations: WebhookDeliveryOperations<TOperation>;
	/** The system actor a background step runs as. */
	systemActor(operation: TOperation, tenantId: string | null, reason: string): ActorContext<TOperation>;
	readonly catalogue: WebhookDeliveryCatalogue<TEventType>;
	/**
	 * Tells whoever must know that an endpoint turned itself off, in the same transaction (the product's notice).
	 * `false` when there was nobody to tell (the tenant is gone): nothing more is reported.
	 */
	onEndpointAutoDisabled(scope: TScope, event: WebhookEndpointAutoDisabled): Promise<boolean>;
	readonly secrets: WebhookSecretsPort;
	readonly sender: WebhookSenderPort;
	readonly ids: { next(): string };
	readonly clock: Clock;
	readonly random: () => number;
	readonly log: WebhookDeliveryLog;
	readonly policy?: DeliveryRetryPolicy;
}

/** A delivery ready to send: the signed request, and what it was read at. */
interface PreparedDelivery {
	readonly delivery: StoredWebhookDelivery;
	readonly url: string;
	readonly body: string;
	readonly headers: Readonly<Record<string, string>>;
}

type Preparation = { readonly kind: "send"; readonly prepared: PreparedDelivery } | { readonly kind: "skipped" } | { readonly kind: "cancelled" };

/**
 * The outgoing webhook pipeline, under the webhooks' system operations:
 *
 * 1. **Fan-out**: an event becomes one PENDING delivery per active endpoint of its tenant subscribed to its type.
 * 2. **Deliver**: a due delivery is claimed (a lease, so one worker sends it), signed with the endpoint's
 *    current (and, in a rotation's grace, previous) secret, POSTed OUTSIDE any transaction, and its outcome
 *    recorded as a conditional transition: SUCCEEDED, FAILED with the next attempt's time, or DEAD.
 * 3. **Endpoint health**: a success resets the endpoint's failure streak, a DEAD delivery extends it, and at the
 *    threshold the endpoint turns itself off and the product is told (in the same transaction).
 *
 * Every step is idempotent: a repeated after-commit handler, a second sweeper on another instance or a retried
 * job changes nothing that already happened.
 *
 * **How to use:** `const engine = new WebhookDeliveryEngine({ uow, operations, systemActor, catalogue, onEndpointAutoDisabled, secrets, sender, ids, clock, random, log })`;
 * then `engine.fanOut(…)` after commit, `engine.sweepOnce()` on a schedule and `engine.purgeExpired()` daily.
 * **Where to use:** the product's webhook module (one instance), driven by after-commit handlers and jobs.
 * **Design:** application service orchestrating ports (unit of work, sender, secrets, clock: Dependency Inversion);
 * idempotent steps; network I/O kept outside transactions.
 */
export class WebhookDeliveryEngine<
	TScope extends WebhookDeliveryScope<TType, TEventType, TDraft>,
	TOperation extends string,
	TType extends string,
	TEventType extends string,
	TDraft,
> {
	private readonly _policy: DeliveryRetryPolicy;
	private readonly _deps: WebhookDeliveryEngineDeps<TScope, TOperation, TType, TEventType, TDraft>;

	/**
	 * Holds the collaborators; the retry policy defaults to {@link WEBHOOK_DELIVERY_RETRY_POLICY}.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the product's composition root.
	 * **Design:** constructor injection (Dependency Inversion).
	 */
	public constructor(deps: WebhookDeliveryEngineDeps<TScope, TOperation, TType, TEventType, TDraft>) {
		this._deps = deps;
		this._policy = deps.policy ?? WEBHOOK_DELIVERY_RETRY_POLICY;
	}

	/**
	 * Fans one event out (once) and answers the ids of its deliveries still waiting for their first attempt.
	 *
	 * **How to use:** `for (const id of await engine.fanOut(eventId, tenantId)) await engine.deliverSafely(id, tenantId)`.
	 * **Where to use:** the after-commit handler of `WebhookEventRecorded`, and the sweep.
	 * **Design:** idempotent step (a fanned-out event is not fanned out again).
	 */
	public fanOut(eventId: string, tenantId: string | null): Promise<readonly string[]> {
		const now = epochMs(this._deps.clock.now());
		const operation = this._deps.operations.sweep;
		return this._deps.uow.runSystemOperation(operation, this._deps.systemActor(operation, tenantId, "Fan an outgoing webhook event out"), async (scope) => {
			const event = await scope.webhookEvents.find(eventId);
			if (event === null) {
				return [];
			}
			if (event.fannedOutAt === null) {
				const type = this._deps.catalogue.eventType(event.eventType);
				// A test event has exactly one delivery, created by the member's request: it is never fanned out.
				const receivers = type === this._deps.catalogue.testType ? [] : await scope.endpoints.idsReceiving(event.tenantId, type);
				await scope.deliveries.createPending(
					receivers.map((endpointId: string) => ({ id: this._deps.ids.next(), tenantId: event.tenantId, endpointId, eventId: event.id, eventType: type, dueAt: now })),
				);
				await scope.webhookEvents.markFannedOut(event.id, now);
			}
			return scope.deliveries.pendingIdsOfEvent(event.id);
		});
	}

	/**
	 * Makes one attempt at a delivery, if it is due and nobody else holds it. Never rejects for the endpoint's sake.
	 *
	 * **How to use:** `const run = await engine.deliver(deliveryId, tenantId)`.
	 * **Where to use:** callers that want failures to surface; background callers use {@link deliverSafely}.
	 * **Design:** prepare (transaction) → send (no transaction) → record (transaction, conditional transition).
	 */
	public async deliver(deliveryId: string, tenantId: string | null): Promise<DeliveryRun> {
		const operation = this._deps.operations.deliver;
		const actor = this._deps.systemActor(operation, tenantId, "Send an outgoing webhook delivery");
		const preparation = await this._deps.uow.runSystemOperation(operation, actor, (scope) => this.prepare(scope, deliveryId));
		if (preparation.kind !== "send") {
			return preparation.kind;
		}
		const { prepared } = preparation;
		// The network call is outside every transaction: a slow endpoint never holds a database connection.
		const outcome = await this._deps.sender.send({ url: prepared.url, body: prepared.body, headers: prepared.headers });
		const at = epochMs(this._deps.clock.now());
		const transition = nextDeliveryState(prepared.delivery.attempts, outcome.succeeded, at, this._policy, this._deps.random);
		await this._deps.uow.runSystemOperation(operation, actor, async (scope) => {
			const recorded = await scope.deliveries.recordAttempt(prepared.delivery.id, prepared.delivery.attempts, transition, {
				at,
				statusCode: outcome.statusCode,
				error: outcome.error,
				durationMs: outcome.durationMs,
			});
			if (recorded && transition.status !== "FAILED") {
				await this.recordEndpointHealth(scope, prepared.delivery.endpointId, transition, at);
			}
		});
		return "sent";
	}

	/**
	 * One sweep: events that missed their immediate fan-out, then every delivery that is due.
	 *
	 * **How to use:** `await engine.sweepOnce()` from a repeating job.
	 * **Where to use:** the product's webhook sweep job.
	 * **Design:** batched, bounded-concurrency catch-up (safe to run on several instances at once).
	 */
	public async sweepOnce(): Promise<SweepResult> {
		const now = epochMs(this._deps.clock.now());
		const operation = this._deps.operations.sweep;
		const actor = this._deps.systemActor(operation, null, "Sweep outgoing webhooks");
		const unfanned = await this._deps.uow.runSystemOperation(operation, actor, (scope) =>
			scope.webhookEvents.unfannedIdsBefore(epochMs(now - WEBHOOK_FAN_OUT_GRACE_MS), WEBHOOK_SWEEP_BATCH),
		);
		for (const eventId of unfanned) {
			await this.fanOut(eventId, null);
		}
		const due = await this._deps.uow.runSystemOperation(operation, actor, (scope) => scope.deliveries.dueIds(now, WEBHOOK_SWEEP_BATCH));
		for (let start = 0; start < due.length; start += WEBHOOK_SEND_CONCURRENCY) {
			await Promise.all(due.slice(start, start + WEBHOOK_SEND_CONCURRENCY).map((deliveryId: string) => this.deliverSafely(deliveryId)));
		}
		return { fannedOut: unfanned.length, attempted: due.length };
	}

	/**
	 * Deletes events past the retention window (their deliveries go with them); answers how many.
	 *
	 * **How to use:** `const purged = await engine.purgeExpired()` from a daily job.
	 * **Where to use:** the product's retention job.
	 * **Design:** batched deletes until a short round (bounded transactions).
	 */
	public async purgeExpired(): Promise<number> {
		const cutoff = epochMs(this._deps.clock.now() - WEBHOOK_EVENT_RETENTION_MS);
		const operation = this._deps.operations.retention;
		const actor = this._deps.systemActor(operation, null, "Purge outgoing webhook events past their retention");
		let purged = 0;
		let round = 0;
		do {
			round = await this._deps.uow.runSystemOperation(operation, actor, (scope) => scope.webhookEvents.purgeCreatedBefore(cutoff, WEBHOOK_SWEEP_BATCH));
			purged += round;
		} while (round === WEBHOOK_SWEEP_BATCH);
		return purged;
	}

	/**
	 * {@link deliver} for a background caller: a failure is logged, and the delivery is picked up again later.
	 *
	 * **How to use:** `void engine.deliverSafely(deliveryId, tenantId)`.
	 * **Where to use:** after-commit handlers and the sweep.
	 * **Design:** error boundary (log and continue; the sweep is the retry).
	 */
	public async deliverSafely(deliveryId: string, tenantId: string | null = null): Promise<DeliveryRun | null> {
		try {
			return await this.deliver(deliveryId, tenantId);
		} catch (error) {
			this._deps.log.error({ event: "webhooks.outbound.deliver_failed", deliveryId, ...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data) });
			return null;
		}
	}

	/**
	 * Claims the delivery and builds its signed request, or says why it is skipped or cancelled.
	 *
	 * **Design:** private step inside one transaction (lease claim makes it single-sender).
	 */
	private async prepare(scope: TScope, deliveryId: string): Promise<Preparation> {
		const now = epochMs(this._deps.clock.now());
		const delivery = await scope.deliveries.findById(deliveryId);
		if (delivery === null || !(await scope.deliveries.claim(deliveryId, now, epochMs(now + WEBHOOK_DELIVERY_LEASE_MS)))) {
			return { kind: "skipped" };
		}
		const endpoint = await scope.endpoints.findById(delivery.endpointId);
		if (endpoint === null || !endpoint.isActive) {
			await scope.deliveries.cancel(deliveryId, "The endpoint was switched off or removed before this delivery was sent.", now);
			return { kind: "cancelled" };
		}
		const event = await scope.webhookEvents.find(delivery.eventId);
		if (event === null) {
			await scope.deliveries.cancel(deliveryId, "The event is no longer kept.", now);
			return { kind: "cancelled" };
		}
		// Re-validated against the catalogue: nothing leaves the platform that the catalogue does not describe.
		const body = JSON.stringify(this._deps.catalogue.envelope(event));
		const secrets = endpoint.signingSecretCiphertexts(now).map((ciphertext: string): string => this._deps.secrets.open(ciphertext, endpoint.id));
		const headers = webhookDeliveryHeaders({ deliveryId, secrets, timestamp: signingTimestamp(now), body });
		return { kind: "send", prepared: { delivery, url: endpoint.snapshot.url, body, headers } };
	}

	/**
	 * Moves the endpoint's failure streak (compare-and-set, retried against a concurrent member change).
	 *
	 * **Design:** private step (optimistic concurrency with bounded retries).
	 */
	private async recordEndpointHealth(scope: TScope, endpointId: string, transition: DeliveryTransition, at: EpochMs): Promise<void> {
		for (let attempt = 0; attempt < ENDPOINT_SAVE_ATTEMPTS; attempt += 1) {
			const endpoint = await scope.endpoints.findById(endpointId);
			if (endpoint === null) {
				return;
			}
			if (transition.status === "SUCCEEDED") {
				endpoint.recordDeliverySucceeded(at);
			} else {
				endpoint.recordDeliveryDead(at);
			}
			if (await scope.endpoints.save(endpoint)) {
				await this.reportTurnedOff(scope, endpoint);
				return;
			}
		}
		this._deps.log.warn({ event: "webhooks.outbound.endpoint_health_conflict", endpointId });
	}

	/**
	 * Tells the product about each automatic switch-off the endpoint recorded, and logs it.
	 *
	 * **Design:** private step draining the aggregate's domain events.
	 */
	private async reportTurnedOff(scope: TScope, endpoint: WebhookEndpoint<TType>): Promise<void> {
		// The endpoint's only event is its automatic switch-off; a new kind of event stops this assignment compiling.
		const switchedOff: readonly WebhookEndpointAutoDisabled[] = endpoint.pullEvents();
		for (const event of switchedOff) {
			if (!(await this._deps.onEndpointAutoDisabled(scope, event))) {
				return;
			}
			this._deps.log.warn({ event: "webhooks.outbound.endpoint_auto_disabled", endpointId: event.endpointId, tenantId: event.tenantId });
		}
	}
}
