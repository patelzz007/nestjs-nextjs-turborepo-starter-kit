import { DomainError } from "@kit/core";

/** The codes webhook errors carry. The product's error-code list must include them (its presentation maps them to statuses). */
export type WebhookErrorCode = "NOT_FOUND" | "CONFLICT" | "VALIDATION_ERROR" | "WEBHOOKS_NOT_CONFIGURED";

/**
 * No live endpoint with this id in the tenant (another tenant's endpoint is answered alike).
 *
 * **How to use:** `throw new WebhookEndpointNotFoundError(endpointId)`.
 * **Where to use:** endpoint lookups and the aggregate's live check.
 * **Design:** typed domain error (the code maps to 404; no tenant existence leak).
 */
export class WebhookEndpointNotFoundError extends DomainError {
	public readonly code: WebhookErrorCode = "NOT_FOUND";

	/**
	 * Carries the endpoint id in the details.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass (Liskov-safe).
	 */
	public constructor(endpointId: string) {
		super("Webhook endpoint not found.", { endpointId, reason: "WEBHOOK_ENDPOINT_NOT_FOUND" });
	}
}

/**
 * No delivery with this id in the tenant.
 *
 * **How to use:** `throw new WebhookDeliveryNotFoundError(deliveryId)`.
 * **Where to use:** delivery lookups (detail, redeliver).
 * **Design:** typed domain error (404).
 */
export class WebhookDeliveryNotFoundError extends DomainError {
	public readonly code: WebhookErrorCode = "NOT_FOUND";

	/**
	 * Carries the delivery id in the details.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor(deliveryId: string) {
		super("Webhook delivery not found.", { deliveryId, reason: "WEBHOOK_DELIVERY_NOT_FOUND" });
	}
}

/**
 * The tenant already has as many live endpoints as it may.
 *
 * **How to use:** `throw new WebhookEndpointLimitReachedError(MAX_ENDPOINTS)`.
 * **Where to use:** the create-endpoint command handler.
 * **Design:** typed domain error (409).
 */
export class WebhookEndpointLimitReachedError extends DomainError {
	public readonly code: WebhookErrorCode = "CONFLICT";

	/**
	 * Carries the limit in the message and details.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor(limit: number) {
		super(`A business can have at most ${String(limit)} webhook endpoints. Remove one first.`, { limit, reason: "WEBHOOK_ENDPOINT_LIMIT_REACHED" });
	}
}

/**
 * The address is not one the platform will call (not HTTPS, credentials in it, a private or local host).
 *
 * **How to use:** `throw new WebhookEndpointUrlRefusedError(message, refusal)`.
 * **Where to use:** endpoint URL validation (create and edit).
 * **Design:** typed domain error (400 on the `url` field; SSRF guard result).
 */
export class WebhookEndpointUrlRefusedError extends DomainError {
	public readonly code: WebhookErrorCode = "VALIDATION_ERROR";

	/**
	 * Carries the refusal kind against the `url` field.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor(message: string, refusal: string) {
		super(message, { field: "url", reason: "WEBHOOK_ENDPOINT_URL_REFUSED", refusal });
	}
}

/**
 * Someone else changed the endpoint between this request's read and its write.
 *
 * **How to use:** `if (!(await repository.save(endpoint))) throw new WebhookEndpointChangedError(endpoint.id)`.
 * **Where to use:** command handlers after a failed compare-and-set.
 * **Design:** typed domain error (409, optimistic concurrency).
 */
export class WebhookEndpointChangedError extends DomainError {
	public readonly code: WebhookErrorCode = "CONFLICT";

	/**
	 * Carries the endpoint id in the details.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor(endpointId: string) {
		super("The webhook endpoint was changed by someone else. Reload it and try again.", { endpointId, reason: "WEBHOOK_ENDPOINT_CHANGED" });
	}
}

/**
 * A test or redelivery needs an endpoint that is switched on.
 *
 * **How to use:** `if (!endpoint.isActive) throw new WebhookEndpointNotActiveError(endpoint.id)`.
 * **Where to use:** the test and redeliver command handlers.
 * **Design:** typed domain error (409).
 */
export class WebhookEndpointNotActiveError extends DomainError {
	public readonly code: WebhookErrorCode = "CONFLICT";

	/**
	 * Carries the endpoint id in the details.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor(endpointId: string) {
		super("Turn the webhook endpoint on first.", { endpointId, reason: "WEBHOOK_ENDPOINT_NOT_ACTIVE" });
	}
}

/**
 * A delivery that is still queued or retrying cannot be queued again.
 *
 * **How to use:** `throw new WebhookDeliveryInProgressError(deliveryId)`.
 * **Where to use:** the redeliver command handler.
 * **Design:** typed domain error (409).
 */
export class WebhookDeliveryInProgressError extends DomainError {
	public readonly code: WebhookErrorCode = "CONFLICT";

	/**
	 * Carries the delivery id in the details.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor(deliveryId: string) {
		super("This delivery is already queued.", { deliveryId, reason: "WEBHOOK_DELIVERY_IN_PROGRESS" });
	}
}

/**
 * Outgoing webhooks are off on this deployment: no secret key ring, so no secret can be sealed (503).
 *
 * **How to use:** `throw new WebhooksNotConfiguredError()`.
 * **Where to use:** the secrets adapter when no key ring is configured.
 * **Design:** typed domain error (feature unavailable, never a silent no-op).
 */
export class WebhooksNotConfiguredError extends DomainError {
	public readonly code: WebhookErrorCode = "WEBHOOKS_NOT_CONFIGURED";

	/**
	 * A fixed, user-facing message.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** `DomainError` subclass.
	 */
	public constructor() {
		super("Webhooks are not set up on this platform yet. Ask the platform team to turn them on.");
	}
}
