// @kit/hitpay — HitPay in Effect, with a Promise façade (decision E1) and a PaymentGatewayPort adapter (ADR 020).
// Programs: `HitpayApi`; Promise face: `HitpayClient`; port adapter: `HitpayPaymentGateway`; webhooks: signature
// scheme, event classification and delivery identity. No network call is ever made by a test (decision E8).
export { HitpayApi, type HitpayProgram } from "./hitpay-api";
export { HitpayClient } from "./hitpay-client";
export { HITPAY_BASE_URLS, hitpayEndpoint, HitpayOptionsSchema, type HitpayOptions, type HitpayOptionsInput } from "./hitpay-options";
export * from "./hitpay-schemas";
export { HitpayPaymentGateway } from "./hitpay.gateway";
export {
	HITPAY_EVENT_OBJECT_HEADER,
	HITPAY_EVENT_TYPE_HEADER,
	HITPAY_SIGNATURE_SCHEME,
	hitpayCallbackEnvelope,
	hitpayEventOf,
	hitpayStatusOf,
	type HitpayEvent,
} from "./hitpay-webhooks";
