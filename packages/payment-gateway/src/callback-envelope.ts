import type { GatewayCallbackEnvelope } from "./payment-gateway.port";

/** Separates the signed fields a derived delivery id is built from. */
export const DELIVERY_ID_SEPARATOR = ":";

/** A callback whose identity could not be read. */
export const NO_ENVELOPE: GatewayCallbackEnvelope = { deliveryId: null, eventType: null };

/**
 * A delivery id from signed parts, or null when a required part is missing or blank. An optional part (a bill's
 * `paid_at` before it is paid) is kept as an empty segment, so the id's shape never depends on it.
 *
 * **How to use:** `derivedDeliveryId([id, status], [updatedAt])`.
 * **Where to use:** a gateway's `callbackEnvelope`, for gateways that send no delivery id of their own.
 * **Design:** SRP — one derivation, pure; the same shape for every adapter (DRY).
 */
export function derivedDeliveryId(required: readonly (string | undefined)[], optional: readonly (string | undefined)[] = []): string | null {
	if (required.some((part: string | undefined): boolean => part === undefined || part.trim().length === 0)) {
		return null;
	}
	return [...required, ...optional].map((part: string | undefined): string => part ?? "").join(DELIVERY_ID_SEPARATOR);
}
