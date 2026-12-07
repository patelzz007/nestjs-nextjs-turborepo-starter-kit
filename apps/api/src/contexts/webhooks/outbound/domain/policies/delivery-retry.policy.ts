// The retry policy is @kit/webhook's (ADR 082): ten attempts over about three hours, with jitter.
export { deliveryRetryDelayMs, nextDeliveryState, WEBHOOK_DELIVERY_RETRY_POLICY, type DeliveryRetryPolicy, type DeliveryTransition } from "@kit/webhook";
