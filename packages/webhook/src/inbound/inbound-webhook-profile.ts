// A provider's profile reads, from a request whose signature already verified, the delivery's identity (what a
// redelivery repeats and a new delivery never does) and the provider's name for the event. Some providers send their
// own delivery id; for the rest one is derived from the signed fields that change exactly when the news does (a
// bill's state, a purchase's status and update time, a message's status). Every derived id is built from SIGNED
// bytes only.

import type { InboundWebhookRequest } from "@kit/signature";
import { z } from "zod";

import { RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH, RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH } from "../contracts/received";

/** A delivery's identity and event name; either is null when the request does not carry it. */
export interface InboundWebhookEnvelope {
	readonly deliveryId: string | null;
	readonly eventType: string | null;
}

/** How one provider's deliveries are told apart. `TProvider` is the product's provider list. */
export interface InboundWebhookProfile<TProvider extends string = string> {
	readonly provider: TProvider;
	/** Read only after the signature verified: nothing in an unverified request is trusted. */
	envelopeOf(request: InboundWebhookRequest): InboundWebhookEnvelope;
}

const DeliveryIdSchema = z.string().trim().min(1).max(RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH);
const EventTypeSchema = z.string().trim().min(1).max(RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH);

/** Separates the signed fields a derived delivery id is built from. */
export const DERIVED_DELIVERY_ID_SEPARATOR = ":";

/**
 * A delivery id from its parts, or null when a part is missing or the id would be too long to store.
 *
 * **How to use:** `deliveryId: deliveryIdOf([payload.id, payload.state, payload.updatedAt])`.
 * **Where to use:** a provider profile's `envelopeOf`, for providers that send no delivery id.
 * **Design:** pure, zod-validated builder from signed fields only.
 */
export function deliveryIdOf(parts: readonly (string | undefined)[]): string | null {
	const present = parts.filter((part: string | undefined): part is string => part !== undefined && part.trim().length > 0);
	if (present.length !== parts.length) {
		return null;
	}
	const parsed = DeliveryIdSchema.safeParse(present.join(DERIVED_DELIVERY_ID_SEPARATOR));
	return parsed.success ? parsed.data : null;
}

/**
 * An event name, or null when absent or too long to store.
 *
 * **How to use:** `eventType: eventTypeOf(payload.event)`.
 * **Where to use:** a provider profile's `envelopeOf`.
 * **Design:** pure, zod-validated normaliser.
 */
export function eventTypeOf(value: string | undefined): string | null {
	const parsed = EventTypeSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}
