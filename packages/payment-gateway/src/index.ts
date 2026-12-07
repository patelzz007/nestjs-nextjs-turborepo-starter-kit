// The gateway-neutral core: the port every adapter implements (split by capability), its error and the mapping from
// `@kit/effect`'s vendor errors, the shared adapter base, the HTTP seam type and the money helpers. Each gateway is a
// kit of its own (`@kit/billplz`, `@kit/chip`, `@kit/hitpay`); the fake and the contract are in `./testing`.
export { DELIVERY_ID_SEPARATOR, derivedDeliveryId, NO_ENVELOPE } from "./callback-envelope";
export { GatewayCurrencySchema, GatewayNameSchema, GatewayPaymentStatusSchema, type GatewayCurrency, type GatewayName, type GatewayPaymentStatus } from "./contracts/index";
export { decimalToMinor, minorToDecimal } from "./money";
export { PaymentGatewayError, paymentGatewayErrorOf } from "./payment-gateway-error";
export type {
	CheckoutPort,
	CheckoutRequest,
	CheckoutSession,
	GatewayCallback,
	GatewayCallbackEnvelope,
	GatewayPaymentUpdate,
	PaymentCallbackPort,
	PaymentGatewayPort,
	PaymentStatusPort,
	RefundOutcome,
	RefundPort,
} from "./payment-gateway.port";
export { JsonValueSchema, parseJsonBody, type JsonValue, type ProviderHttp, type ProviderHttpRequest, type ProviderHttpResponse } from "./provider-http";
export { SignedCallbackGateway } from "./signed-callback-gateway";
