import { BillplzPaymentGateway } from "@kit/billplz";
import { ChipPaymentGateway } from "@kit/chip";
import { fetchLikeHttpClient } from "@kit/effect";
import { HitpayPaymentGateway } from "@kit/hitpay";
import type { ProviderHttp } from "@kit/payment-gateway";
import { FakePaymentGateway } from "@kit/payment-gateway/testing";
import type { WebhookSignatureVerifier } from "@kit/signature";
import { PaymentProviderNameSchema, type PaymentProviderName } from "@workspace/shared";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import type { PaymentsConfig } from "../../../../config/api-config.schema";
import type { PaymentCallbackVerifiersPort } from "../../application/ports/payment-callback-verifiers.port";
import type { PaymentProvidersPort } from "../../application/ports/payment-providers.port";
import { DomainErrorPaymentGateway, type VerifyingPaymentGateway } from "./domain-error-gateway";

/** A gateway adapter that holds an HTTP connection pool to release on shutdown. */
interface DisposableGateway {
	dispose(): Promise<void>;
}

/**
 * The gateways configured for this deployment (`PAYMENTS_*`, `BILLPLZ_*`, `CHIP_*`, `HITPAY_*`), each built once from its
 * kit (`@kit/billplz`, `@kit/chip`, `@kit/hitpay`, the fake in `@kit/payment-gateway/testing`) with plain settings (R7),
 * its errors translated into the platform's, with its callback verifier. A fetch-shaped `http` replaces the kits'
 * production HTTP client (tests); without it each kit uses its own pooled client.
 */
export class ConfiguredPaymentProviders implements PaymentProvidersPort, PaymentCallbackVerifiersPort {
	private readonly providers: ReadonlyMap<PaymentProviderName, VerifyingPaymentGateway>;
	private readonly disposables: readonly DisposableGateway[];

	public constructor(config: PaymentsConfig, http: ProviderHttp | null = null) {
		const transport: Layer.Layer<HttpClient.HttpClient> | null = http === null ? null : fetchLikeHttpClient(http);
		const configured: [PaymentProviderName, VerifyingPaymentGateway][] = [];
		const disposables: DisposableGateway[] = [];
		if (config.billplz !== null) {
			const billplz = new BillplzPaymentGateway(config.billplz, transport);
			configured.push(["BILLPLZ", billplz]);
			disposables.push(billplz);
		}
		if (config.chip !== null) {
			const chip = new ChipPaymentGateway(config.chip, transport);
			configured.push(["CHIP", chip]);
			disposables.push(chip);
		}
		if (config.hitpay !== null) {
			const hitpay = new HitpayPaymentGateway(config.hitpay, transport);
			configured.push(["HITPAY", hitpay]);
			disposables.push(hitpay);
		}
		if (config.fakeSecret !== null) {
			configured.push(["FAKE", new FakePaymentGateway(config.fakeSecret)]);
		}
		this.providers = new Map(configured.map(([name, gateway]): [PaymentProviderName, VerifyingPaymentGateway] => [name, new DomainErrorPaymentGateway(gateway)]));
		this.disposables = disposables;
	}

	public callbackVerifier(name: PaymentProviderName): WebhookSignatureVerifier | null {
		return this.providers.get(name)?.callbackVerifier ?? null;
	}

	public get(name: PaymentProviderName): VerifyingPaymentGateway | null {
		return this.providers.get(name) ?? null;
	}

	public configured(): readonly PaymentProviderName[] {
		return PaymentProviderNameSchema.options.filter((name: PaymentProviderName): boolean => this.providers.has(name));
	}

	/** Releases every gateway's HTTP connection pool (Nest calls it on shutdown). */
	public async onModuleDestroy(): Promise<void> {
		await Promise.all(this.disposables.map((gateway: DisposableGateway): Promise<void> => gateway.dispose()));
	}
}
