import type { PaymentGatewayPort } from "@kit/payment-gateway";
import type { PaymentProviderName } from "@workspace/shared";

/** The gateways this deployment is configured for (ADR 020), by name. Each adapter comes from `@kit/payment-gateway`. */
export interface PaymentProvidersPort {
	/** The gateway's adapter, or null when this deployment isn't configured for it. */
	get(name: PaymentProviderName): PaymentGatewayPort | null;
	/** The names of the gateways this deployment is configured for, in `PaymentProviderNameSchema` order. */
	configured(): readonly PaymentProviderName[];
}
