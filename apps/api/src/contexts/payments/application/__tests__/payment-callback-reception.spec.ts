import { UnauthorizedException } from "@nestjs/common";
import type { PaymentProviderName } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import type {
	InboundWebhookHandling,
	InboundWebhookReceiverPort,
	ReceiveWebhookInput,
	SignatureCheck,
	WebhookReception,
	WebhookSignatureVerifier,
} from "../../../webhooks/inbound/public-api";
import { ReconcilePaymentsCommand } from "../commands/reconcile-payments/reconcile-payments.command";
import { ReconcilePaymentsHandler } from "../commands/reconcile-payments/reconcile-payments.handler";
import type { PaymentCallbackVerifiersPort } from "../ports/payment-callback-verifiers.port";
import type { ProviderCallback } from "../ports/payment-provider.port";
import { callbackSignatureRejected, PaymentCallbackReception } from "../services/payment-callback-reception";
import type { PaymentsService, ReconciliationRun } from "../services/payments.service";

const ACTOR: ActorContext = systemActor("payments.callback.apply", "job", null, "gateway callback", null);
const CALLBACK: ProviderCallback = { rawBody: Buffer.from("{}"), headers: {} };

const ACCEPTING: WebhookSignatureVerifier = { verify: (): SignatureCheck => ({ verdict: "VALID" }) };

/** A verifier per gateway, or none for a gateway this deployment isn't set up for. */
class ScriptedVerifiers implements PaymentCallbackVerifiersPort {
	public constructor(private readonly configured: ReadonlySet<PaymentProviderName>) {}

	public callbackVerifier(name: PaymentProviderName): WebhookSignatureVerifier | null {
		return this.configured.has(name) ? ACCEPTING : null;
	}
}

/** The receiver's contract reduced to its turns: no key → not configured; a refused signature → rejected; else handed over. */
class TurnTakingReceiver implements InboundWebhookReceiverPort {
	public signatureValid = true;
	public readonly handled: string[] = [];

	public async receive<TResult>(input: ReceiveWebhookInput<TResult>): Promise<WebhookReception<TResult>> {
		if (input.verifier === null) {
			throw input.notConfigured();
		}
		if (!this.signatureValid) {
			throw input.rejected({ verdict: "MISSING", reason: "no signature" });
		}
		const handling: InboundWebhookHandling<TResult> = await input.handle({ deliveryId: "delivery-1", eventType: null });
		this.handled.push(input.profile.provider);
		return { kind: "handled", ...handling };
	}
}

function reception(applied: "applied" | "rejected", receiver: TurnTakingReceiver, configured: readonly PaymentProviderName[] = ["FAKE"]): PaymentCallbackReception {
	const payments: Pick<PaymentsService, "applyCallback"> = { applyCallback: () => Promise.resolve(applied) };
	return new PaymentCallbackReception(new ScriptedVerifiers(new Set(configured)), payments, receiver);
}

describe("PaymentCallbackReception", () => {
	it("hands a verified callback to the payments service under its gateway's profile", async () => {
		const receiver = new TurnTakingReceiver();

		await expect(reception("applied", receiver).receive(ACTOR, "FAKE", CALLBACK)).resolves.toBeUndefined();
		expect(receiver.handled).toStrictEqual(["FAKE_PAYMENTS"]);
	});

	it("answers 401 for a gateway with no key here, a bad signature, and a signed body the gateway's reader refuses", async () => {
		const receiver = new TurnTakingReceiver();
		await expect(reception("applied", receiver).receive(ACTOR, "CHIP", CALLBACK)).rejects.toBeInstanceOf(UnauthorizedException);

		receiver.signatureValid = false;
		await expect(reception("applied", receiver).receive(ACTOR, "FAKE", CALLBACK)).rejects.toBeInstanceOf(UnauthorizedException);

		await expect(reception("rejected", new TurnTakingReceiver()).receive(ACTOR, "FAKE", CALLBACK)).rejects.toBeInstanceOf(UnauthorizedException);
		expect(callbackSignatureRejected().getStatus()).toBe(401);
	});
});

describe("ReconcilePaymentsHandler", () => {
	it("runs the payments service's reconciliation as the command's actor", async () => {
		const run: ReconciliationRun = { checked: 2, changed: 1, failed: 0 };
		const asked: ActorContext[] = [];
		const payments: Pick<PaymentsService, "reconcile"> = {
			reconcile: (actor: ActorContext): Promise<ReconciliationRun> => {
				asked.push(actor);
				return Promise.resolve(run);
			},
		};

		await expect(new ReconcilePaymentsHandler(payments).execute(new ReconcilePaymentsCommand(ACTOR))).resolves.toBe(run);
		expect(asked).toStrictEqual([ACTOR]);
	});
});
