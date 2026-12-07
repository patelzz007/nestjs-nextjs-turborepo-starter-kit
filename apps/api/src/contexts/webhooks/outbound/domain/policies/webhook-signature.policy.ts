// How a delivery is signed is @kit/webhook's (ADR 082): a timestamped HMAC, both secrets during a rotation's grace.
export { signingTimestamp, webhookDeliveryHeaders, webhookSignatureHeader } from "@kit/webhook";
