// Zod schemas only: no Node, NestJS or framework code, so web and mobile can import this entry (R8).
import { z } from "zod";

/**
 * Where a payment stands at the gateway, in the package's own words (R1: no application types). `PENDING` until the
 * payer finishes (or abandons) checkout; `PAID` once the gateway confirms the money; `FAILED` after a declined
 * attempt (the payer may retry on the same checkout); `CANCELLED` when it can no longer be paid (cancelled,
 * expired, deleted); `REFUNDED` after a full refund or a chargeback.
 */
export const GatewayPaymentStatusSchema = z.enum(["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"]);
export type GatewayPaymentStatus = z.output<typeof GatewayPaymentStatusSchema>;

/** ISO 4217 currencies every gateway in the package settles. Billplz, CHIP and HitPay all take Malaysian ringgit. */
export const GatewayCurrencySchema = z.enum(["MYR"]);
export type GatewayCurrency = z.output<typeof GatewayCurrencySchema>;

/** The gateways the package has an adapter for; `FAKE` is the deterministic one in `./testing`. */
export const GatewayNameSchema = z.enum(["BILLPLZ", "CHIP", "HITPAY", "FAKE"]);
export type GatewayName = z.output<typeof GatewayNameSchema>;
