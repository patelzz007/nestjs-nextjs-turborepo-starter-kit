import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { describeRoutes, mountWithRecorder, sent } from "../../../../../e2e/support/controller-harness";
import { systemActor } from "../../../../platform/application/actor-context";
import { ReconcilePaymentsCommand } from "../../application/commands/reconcile-payments/reconcile-payments.command";
import { PAYMENT_RECONCILE_OPERATION } from "../../application/payments.tokens";
import { PaymentCallbacksController } from "../http/payment-callbacks.controller";
import { TenantPaymentsController } from "../http/tenant-payments.controller";
import { PaymentReconciliationCron } from "../jobs/payment-reconciliation.cron";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the services' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const MERCHANT = { tenantId: "org-1" };
const SLUG = { tenantSlug: "brew-and-bean" };
const PAYMENT = { ...SLUG, paymentId: "payment-1" };
const RECEIVED = { received: true };

/** A signed gateway callback as Fastify hands it over: the raw bytes, and header names in any case. */
const CALLBACK = { rawBody: Buffer.from("id=bill-1&paid=true"), headers: { "X-Signature": "abc" } };
const INBOUND = { rawBody: CALLBACK.rawBody, headers: { "x-signature": "abc" } };

describeRoutes(PaymentCallbacksController, "controller", [
	{ handler: "billplz", args: [CALLBACK, ACTOR], calls: "receive", with: [ACTOR, "BILLPLZ", INBOUND], replies: RECEIVED },
	{ handler: "chip", args: [CALLBACK, ACTOR], calls: "receive", with: [ACTOR, "CHIP", INBOUND], replies: RECEIVED },
	{ handler: "hitpay", args: [CALLBACK, ACTOR], calls: "receive", with: [ACTOR, "HITPAY", INBOUND], replies: RECEIVED },
	{ handler: "fake", args: [CALLBACK, ACTOR], calls: "receive", with: [ACTOR, "FAKE", INBOUND], replies: RECEIVED },
]);

describeRoutes(TenantPaymentsController, "controller", [
	{ handler: "list", args: [MERCHANT, ACTOR, SLUG, { page: 1 }], calls: "list", with: [ACTOR, "org-1", { page: 1 }] },
	{ handler: "create", args: [MERCHANT, ACTOR, SLUG, "idempotency-1", { amountMinor: 500 }], calls: "create", with: [ACTOR, "org-1", "idempotency-1", { amountMinor: 500 }] },
	{ handler: "providers", args: [MERCHANT, ACTOR, SLUG], calls: "availableProviders", with: [ACTOR, "org-1"] },
	{ handler: "get", args: [MERCHANT, ACTOR, PAYMENT], calls: "get", with: [ACTOR, "org-1", "payment-1"] },
	{ handler: "refund", args: [MERCHANT, ACTOR, PAYMENT], calls: "refund", with: [ACTOR, "org-1", "payment-1"] },
]);

const RECONCILE = sent(ReconcilePaymentsCommand, { actor: systemActor(PAYMENT_RECONCILE_OPERATION, "cron", null, "Ask payment gateways about payments still open", null) });

describeRoutes(PaymentReconciliationCron, "provider", [
	{ handler: "reconcile", args: [], calls: "dispatch", with: [RECONCILE, { kind: "cron", name: "payment-reconciliation" }], answer: { checked: 0 }, replies: undefined },
]);

describe("PaymentReconciliationCron logging", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each([
		[{ checked: 4, settled: 1 }, true],
		[{ checked: 0, settled: 0 }, false],
	])("after a run of %j, logs %s", async (run: object, logs: boolean) => {
		const mounted = await mountWithRecorder(PaymentReconciliationCron, "provider");
		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);
		mounted.recorder.answer("dispatch", run);

		await mounted.instance.reconcile();

		expect(log.mock.calls).toEqual(logs ? [[{ event: "payments.reconciled", ...run }]] : []);
		await mounted.close();
	});
});
