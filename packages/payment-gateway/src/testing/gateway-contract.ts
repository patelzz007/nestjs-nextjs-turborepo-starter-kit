import type { CheckoutRequest, GatewayCallback, PaymentGatewayPort } from "../payment-gateway.port";

/** The checkout every contract check opens: 10.00 MYR, HTTPS return and callback URLs. */
export const CONTRACT_CHECKOUT: CheckoutRequest = {
	paymentId: "pi-1",
	amountMinor: 1_000,
	currency: "MYR",
	description: "Order",
	payerName: "Payer",
	payerEmail: "payer@example.com",
	returnUrl: "https://app.example.com/return",
	callbackUrl: "https://api.example.com/callback",
};

/** What the contract needs to exercise one adapter. */
export interface GatewayContractSubject {
	/** A fresh adapter whose gateway (scripted in tests) answers the checkout call. */
	readonly gateway: () => PaymentGatewayPort;
	/** A genuine "paid" callback for the checkout just opened (for {@link CONTRACT_CHECKOUT}'s amount). */
	readonly paidCallback: (gateway: PaymentGatewayPort, providerPaymentId: string) => GatewayCallback;
	/** The same callback with its signature taken away, wherever this gateway carries it. */
	readonly unsigned: (callback: GatewayCallback) => GatewayCallback;
}

/**
 * One rule of the contract: opens a checkout on a fresh adapter and returns what it found wrong (empty when kept).
 *
 * **Design:** SRP — each rule is one small function; the list below is the contract (OCP: a new rule is one entry).
 */
type ContractRule = (subject: GatewayContractSubject) => Promise<readonly string[]>;

/** Whether a URL string is an absolute HTTPS URL. */
const HTTPS_URL = /^https:\/\/[^\s/]+/u;

const CONTRACT_RULES: readonly ContractRule[] = [
	async ({ gateway }): Promise<readonly string[]> => {
		const session = await gateway().createCheckout(CONTRACT_CHECKOUT);
		return [
			...(session.providerPaymentId.length === 0 ? ["createCheckout answered an empty providerPaymentId"] : []),
			...(HTTPS_URL.test(session.checkoutUrl) ? [] : [`createCheckout answered a checkout URL that is not HTTPS: ${session.checkoutUrl}`]),
		];
	},
	async ({ gateway, paidCallback }): Promise<readonly string[]> => {
		const adapter = gateway();
		const session = await adapter.createCheckout(CONTRACT_CHECKOUT);
		const callback = paidCallback(adapter, session.providerPaymentId);
		const update = await adapter.readCallback(callback);
		return [
			...(adapter.verifyCallback(callback) ? [] : ["verifyCallback refused a genuine callback"]),
			...(adapter.concernsPayment(callback) ? [] : ["concernsPayment answered false for a payment callback"]),
			...(update?.status === "PAID" ? [] : [`readCallback did not read a genuine paid callback as PAID (got ${update?.status ?? "null"})`]),
			...(update?.providerPaymentId === session.providerPaymentId ? [] : ["readCallback named another payment"]),
			...(update?.amountMinor === CONTRACT_CHECKOUT.amountMinor ? [] : ["readCallback lost the amount"]),
		];
	},
	async ({ gateway, paidCallback, unsigned }): Promise<readonly string[]> => {
		const adapter = gateway();
		const session = await adapter.createCheckout(CONTRACT_CHECKOUT);
		const callback = unsigned(paidCallback(adapter, session.providerPaymentId));
		return [
			...(adapter.verifyCallback(callback) ? ["verifyCallback accepted an unsigned callback"] : []),
			...((await adapter.readCallback(callback)) === null ? [] : ["readCallback read an unsigned callback"]),
		];
	},
];

/**
 * Runs the contract every payment adapter keeps (ADR 020: "the fake adapter must be kept honest by contract tests that
 * a real adapter will also run") and answers every violation found; an empty list means the adapter keeps it. The
 * contract: a checkout has an id and an HTTPS URL; a genuine paid callback verifies, concerns a payment and reads as
 * PAID for that checkout with its amount; an unsigned callback is refused and never read.
 *
 * **How to use:** `expect(await verifyGatewayContract({ gateway, paidCallback, unsigned })).toEqual([])`.
 * **Where to use:** each adapter kit's tests (`@kit/billplz`, `@kit/chip`, `@kit/hitpay`), the fake's, and a
 * product's own adapter if it writes one. Framework-free: it returns findings instead of calling a test runner.
 * **Design:** SRP — runs the rules and gathers findings; OCP — the rules are a list; DIP — depends only on the port.
 */
export async function verifyGatewayContract(subject: GatewayContractSubject): Promise<readonly string[]> {
	const findings = await Promise.all(CONTRACT_RULES.map((rule: ContractRule): Promise<readonly string[]> => rule(subject)));
	return findings.flat();
}
