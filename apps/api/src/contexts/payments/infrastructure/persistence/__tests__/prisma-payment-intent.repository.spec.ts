import { PaymentIntentListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { PaymentIntent } from "../../../domain/aggregates/payment-intent.aggregate";
import { PaymentIdsAdapter } from "../../adapters/payment-ids.adapter";
import { pendingPaymentBlocker } from "../../personal-data/payments-erasure";
import { PaymentsScopeFactory } from "../payments-scope.factory";
import { PrismaPaymentIntentRepository } from "../prisma-payment-intent.repository";

const TENANT = "33333333-3333-4333-8333-333333333333";
const NOW = 1_800_000_000_000;
const LATER = 1_800_000_060_000;
/** A payment's amount in sen (RM 25.00). */
const AMOUNT_MINOR = 2_500;

const ROW = {
	id: "p-1",
	tenantId: TENANT,
	provider: "FAKE",
	status: "PENDING",
	amountMinor: AMOUNT_MINOR,
	currency: "MYR",
	description: "Mug",
	payerName: "Ann",
	payerEmail: "ann@acme.test",
	idempotencyKey: "key-1",
	providerPaymentId: null,
	checkoutUrl: null,
	paidAt: null,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
	createdBy: "user",
	updatedBy: "user",
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
};
const PAID_ROW = { ...ROW, id: "p-2", status: "PAID", providerPaymentId: "pp-2", checkoutUrl: "https://pay.test/2", paidAt: BigInt(LATER) };

describe("PrismaPaymentIntentRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaPaymentIntentRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a live payment by id, idempotency key and gateway id, or none", async () => {
		prisma.answer("paymentIntent.findFirst", ROW, null, PAID_ROW, null, ROW, null);

		await expect(repository.findById(TENANT, "p-1")).resolves.toMatchObject({ snapshot: { paidAt: null } });
		await expect(repository.findById(TENANT, "p-1")).resolves.toBeNull();
		await expect(repository.findByIdempotencyKey(TENANT, "key-1")).resolves.toMatchObject({ snapshot: { paidAt: LATER } });
		await expect(repository.findByIdempotencyKey(TENANT, "key-1")).resolves.toBeNull();
		await expect(repository.findByProviderPaymentId("FAKE", "pp-1")).resolves.toMatchObject({ snapshot: { id: "p-1" } });
		await expect(repository.findByProviderPaymentId("FAKE", "pp-1")).resolves.toBeNull();
	});

	it("inserts and updates a payment, open or paid", async () => {
		const open = PaymentIntent.create(
			{
				id: "p-1",
				tenantId: TENANT,
				provider: "FAKE",
				amountMinor: AMOUNT_MINOR,
				currency: "MYR",
				description: "Mug",
				payerName: "Ann",
				payerEmail: "ann@acme.test",
				idempotencyKey: "key-1",
			},
			NOW,
		);
		const paid = PaymentIntent.restore({ ...open.snapshot, status: "PAID", paidAt: LATER });

		await repository.insert(open, "user");
		await repository.insert(paid, "user");
		await repository.update(open, "user");
		await repository.update(paid, "user");

		expect(prisma.argsOf("paymentIntent.create")).toMatchObject([{ data: { paidAt: null, createdAt: BigInt(NOW) } }, { data: { paidAt: BigInt(LATER) } }]);
		expect(prisma.argsOf("paymentIntent.update")).toMatchObject([{ data: { paidAt: null } }, { data: { paidAt: BigInt(LATER) } }]);
	});

	it("appends a gateway event", async () => {
		await repository.appendEvent({
			id: "e-1",
			tenantId: TENANT,
			paymentIntentId: "p-1",
			source: "CALLBACK",
			providerStatus: "paid",
			status: "PAID",
			effect: "APPLIED",
			amountMinor: AMOUNT_MINOR,
			occurredAt: LATER,
			actor: "system",
		});

		expect(prisma.argsOf("paymentEvent.create")).toMatchObject([{ data: { occurredAt: BigInt(LATER), createdBy: "system" } }]);
	});

	it("lists the open payments touched in a window, skipping any without a gateway id", async () => {
		prisma.answer("paymentIntent.findMany", [
			{ id: "p-1", provider: "FAKE", providerPaymentId: "pp-1" },
			{ id: "p-3", provider: "FAKE", providerPaymentId: null },
		]);

		await expect(repository.listOpenTouchedBetween(NOW, LATER, 10)).resolves.toEqual([{ id: "p-1", provider: "FAKE", providerPaymentId: "pp-1" }]);
	});

	it("lists a tenant's payments by status and gateway, continuing after a cursor", async () => {
		prisma.answer("paymentIntent.findMany", [PAID_ROW], [ROW]).answer("paymentIntent.count", 2);
		const filter = { status: { eq: "PAID" }, provider: { eq: "FAKE" } };

		const first = await repository.list(TENANT, PaymentIntentListQuerySchema.parse({ limit: "1", filter }));
		const next = await repository.list(TENANT, PaymentIntentListQuerySchema.parse({ limit: "1", cursor: first.nextCursor, filter }));

		expect(first.items).toHaveLength(1);
		expect(next.items).toMatchObject([{ snapshot: { id: "p-1" } }]);
		expect(prisma.argsOf("paymentIntent.findMany")).toMatchObject([
			{ where: { AND: [{ tenantId: TENANT, isDeleted: false }, { status: { equals: "PAID" } }, { provider: { equals: "FAKE" } }] } },
			{},
		]);
	});
});

describe("payments' small infrastructure", () => {
	it("builds the payments scope on the unit-of-work transaction", () => {
		const events = new TransactionalEventCollector();

		expect(new PaymentsScopeFactory().create(new RecordingPrisma().client, events)).toMatchObject({ events });
	});

	it("generates row ids", () => {
		expect(new PaymentIdsAdapter().next()).not.toBe(new PaymentIdsAdapter().next());
	});

	it("blocks erasure while a payment asked of the person is still open", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("paymentIntent.count", 1, 0);
		const blocker = pendingPaymentBlocker(prisma.transactions());

		await expect(blocker.blockers("user-1", "ann@acme.test")).resolves.toHaveLength(1);
		await expect(blocker.blockers("user-1", "ann@acme.test")).resolves.toEqual([]);
	});
});
