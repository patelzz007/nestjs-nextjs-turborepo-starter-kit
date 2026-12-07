import { DomainEvent } from "@kit/core";
import type { EpochMs } from "@kit/core/contracts";

/**
 * A catalog event was written (in its producer's transaction); after commit it is fanned out at once.
 *
 * **How to use:** `scope.events.record(new WebhookEventRecorded(now, eventId, tenantId))`.
 * **Where to use:** the product's webhook-event writer; its after-commit handler calls `engine.fanOut`.
 * **Design:** immutable domain event (past-tense fact; handlers react after commit).
 */
export class WebhookEventRecorded extends DomainEvent {
	public readonly eventName = "webhooks.WebhookEventRecorded";
	public readonly eventId: string;
	public readonly tenantId: string;

	/**
	 * Captures the recorded event's id and tenant.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** value-only constructor (no behaviour in events).
	 */
	public constructor(occurredAt: EpochMs, eventId: string, tenantId: string) {
		super(occurredAt);
		this.eventId = eventId;
		this.tenantId = tenantId;
	}
}

/**
 * A delivery was queued by a member (a test or a redelivery); after commit it is handed to the sender.
 *
 * **How to use:** `scope.events.record(new WebhookDeliveryQueued(now, deliveryId, tenantId))`.
 * **Where to use:** the test and redeliver command handlers; the after-commit handler calls `engine.deliverSafely`.
 * **Design:** immutable domain event.
 */
export class WebhookDeliveryQueued extends DomainEvent {
	public readonly eventName = "webhooks.WebhookDeliveryQueued";
	public readonly deliveryId: string;
	public readonly tenantId: string;

	/**
	 * Captures the queued delivery's id and tenant.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** value-only constructor.
	 */
	public constructor(occurredAt: EpochMs, deliveryId: string, tenantId: string) {
		super(occurredAt);
		this.deliveryId = deliveryId;
		this.tenantId = tenantId;
	}
}

/**
 * An endpoint turned itself off after too many deliveries in a row gave up.
 *
 * **How to use:** recorded by `WebhookEndpoint.recordDeliveryDead`; read with `endpoint.pullEvents()`.
 * **Where to use:** the delivery engine, which tells the product (`onEndpointAutoDisabled`).
 * **Design:** immutable domain event raised by the aggregate.
 */
export class WebhookEndpointAutoDisabled extends DomainEvent {
	public readonly eventName = "webhooks.WebhookEndpointAutoDisabled";
	public readonly endpointId: string;
	public readonly tenantId: string;
	public readonly url: string;
	public readonly consecutiveFailures: number;

	/**
	 * Captures which endpoint turned off, where it pointed and after how many failures.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** `WebhookEndpoint.recordDeliveryDead`.
	 * **Design:** value-only constructor.
	 */
	public constructor(occurredAt: EpochMs, endpointId: string, tenantId: string, url: string, consecutiveFailures: number) {
		super(occurredAt);
		this.endpointId = endpointId;
		this.tenantId = tenantId;
		this.url = url;
		this.consecutiveFailures = consecutiveFailures;
	}
}

export type WebhookEndpointEvent = WebhookEndpointAutoDisabled;
