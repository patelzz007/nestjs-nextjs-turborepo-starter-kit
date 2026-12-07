import type { GatewayPaymentStatus } from "@kit/payment-gateway/contracts";
import type { PaymentStatus } from "@workspace/shared";

/**
 * A gateway's status (the package's vocabulary) → the platform's payment status. One exhaustive switch: a status
 * the package adds later fails the typecheck here instead of reaching a payment unmapped.
 */
export function paymentStatusOf(status: GatewayPaymentStatus): PaymentStatus {
	switch (status) {
		case "PENDING":
			return "PENDING";
		case "PAID":
			return "PAID";
		case "FAILED":
			return "FAILED";
		case "CANCELLED":
			return "CANCELLED";
		case "REFUNDED":
			return "REFUNDED";
	}
}
