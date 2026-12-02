import type { WebhookEndpoint as WebhookEndpointRow } from "@prisma/client";
import { epochMs, WebhookDeliveryListQuerySchema, WebhookEndpointListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../../../platform/application/events/transactional-event-collector";
import { PrismaReadExecutor } from "../../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import type { NotificationsTransactionalPorts } from "../../../../../notifications/public-api";
import { PrismaWebhookDeliveryRepository, PrismaWebhookEndpointRepository, PrismaWebhookEventStore, webhookEndpointOf } from "../prisma-webhooks.repositories";
import { PrismaWebhooksReadRepository } from "../prisma-webhooks.read-repository";
import { WebhooksScopeFactory } from "../webhooks-scope.factory";

const TENANT = "0193f2c4-0000-7000-8000-0000000a0001";
const ENDPOINT = "0193f2c4-0000-7000-8000-0000000e0001";
const OTHER_ENDPOINT = "0193f2c4-0000-7000-8000-0000000e0002";
const EVENT = "0193f2c4-0000-7000-8000-0000000f0001";
const DELIVERY = "0193f2c4-0000-7000-8000-0000000d0001";
const OTHER_DELIVERY = "0193f2c4-0000-7000-8000-0000000d0002";
const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
/** How many rows one sweep reads in these tests. */
const BATCH = 10;
const MEMBER: ActorContext = {
	kind: "user",
	userId: "member-1",
	sessionId: "session-1",
	tenantId: TENANT,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};

const ENDPOINT_ROW: WebhookEndpointRow = {
	id: ENDPOINT,
	createdAt: BigInt(NOW),
	createdBy: null,
	updatedAt: BigInt(NOW),
	updatedBy: null,
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
	tenantId: TENANT,
	url: "https://hooks.example.com/in",
	description: "Orders",
	eventTypes: ["claim.created"],
	status: "ACTIVE",
	disabledReason: null,
	disabledAt: null,
	secretCiphertext: "sealed",
	secretHint: "abcd",
	previousSecretCiphertext: null,
	previousSecretExpiresAt: null,
	consecutiveFailures: 0,
	lastDeliveryAt: null,
	createdByUserId: "member-1",
	version: 0,
};
const DISABLED_ROW: WebhookEndpointRow = {
	...ENDPOINT_ROW,
	id: OTHER_ENDPOINT,
	status: "DISABLED",
	disabledReason: "FAILING",
	disabledAt: BigInt(LATER),
	previousSecretCiphertext: "old",
	previousSecretExpiresAt: BigInt(LATER),
	lastDeliveryAt: BigInt(LATER),
	isDeleted: true,
	deletedAt: BigInt(LATER),
};
const DELIVERY_ROW = {
	id: DELIVERY,
	createdAt: BigInt(NOW),
	createdBy: null,
	updatedAt: BigInt(NOW),
	updatedBy: null,
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
	tenantId: TENANT,
	endpointId: ENDPOINT,
	eventId: EVENT,
	eventType: "claim.created",
	status: "PENDING",
	attempts: 0,
	nextAttemptAt: BigInt(NOW),
	lastAttemptAt: null,
	lastStatusCode: null,
	lastError: null,
	lastDurationMs: null,
	deliveredAt: null,
	endpoint: { url: "https://hooks.example.com/in" },
};
const DELIVERED_ROW = { ...DELIVERY_ROW, id: OTHER_DELIVERY, status: "SUCCEEDED", attempts: 1, nextAttemptAt: null, lastAttemptAt: BigInt(LATER), deliveredAt: BigInt(LATER) };

describe("PrismaWebhookEndpointRepository", () => {
	const prisma = new RecordingPrisma();
	const endpoints = new PrismaWebhookEndpointRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("locks the tenant's endpoints, counts the live ones and adds one", async () => {
		prisma.answer("webhookEndpoint.count", 2);

		await endpoints.lockTenantEndpoints(TENANT);
		await expect(endpoints.countLive(TENANT)).resolves.toBe(2);
		await endpoints.add(webhookEndpointOf(ENDPOINT_ROW));

		expect(prisma.sqlOf("$executeRaw").some((sql: string): boolean => sql.includes("pg_advisory_xact_lock"))).toBe(true);
		expect(prisma.argsOf("webhookEndpoint.createMany")).toMatchObject([{ data: [{ id: ENDPOINT, eventTypes: ["claim.created"], createdAt: BigInt(NOW) }] }]);
	});

	it("finds a live endpoint or any endpoint by id, or none", async () => {
		prisma.answer("webhookEndpoint.findFirst", ENDPOINT_ROW, null).answer("webhookEndpoint.findUnique", DISABLED_ROW, null);

		await expect(endpoints.findLive(TENANT, ENDPOINT)).resolves.toMatchObject({ snapshot: { id: ENDPOINT, disabledAt: null } });
		await expect(endpoints.findLive(TENANT, ENDPOINT)).resolves.toBeNull();
		await expect(endpoints.findById(OTHER_ENDPOINT)).resolves.toMatchObject({ snapshot: { disabledAt: LATER, previousSecretExpiresAt: LATER, deletedAt: LATER } });
		await expect(endpoints.findById(OTHER_ENDPOINT)).resolves.toBeNull();
	});

	it("saves at the read version only, every nullable column included", async () => {
		prisma.answer("webhookEndpoint.updateMany", { count: 1 }, { count: 0 });

		await expect(endpoints.save(webhookEndpointOf(DISABLED_ROW))).resolves.toBe(true);
		await expect(endpoints.save(webhookEndpointOf(ENDPOINT_ROW))).resolves.toBe(false);
		expect(prisma.argsOf("webhookEndpoint.updateMany")).toMatchObject([
			{ where: { id: OTHER_ENDPOINT, version: 0 }, data: { disabledAt: BigInt(LATER), lastDeliveryAt: BigInt(LATER), deletedAt: BigInt(LATER), version: { increment: 1 } } },
			{ data: { disabledAt: null, previousSecretExpiresAt: null, lastDeliveryAt: null, deletedAt: null } },
		]);
	});

	it("lists the active endpoints receiving a type, every one of them for a test event", async () => {
		prisma.answer("webhookEndpoint.findMany", [{ id: ENDPOINT }]);

		await expect(endpoints.idsReceiving(TENANT, "claim.created")).resolves.toStrictEqual([ENDPOINT]);
		await expect(endpoints.idsReceiving(TENANT, "webhook.test")).resolves.toStrictEqual([ENDPOINT]);
		expect(prisma.argsOf("webhookEndpoint.findMany")).toMatchObject([
			{ where: { tenantId: TENANT, isDeleted: false, status: "ACTIVE", eventTypes: { has: "claim.created" } } },
			{ where: { tenantId: TENANT, isDeleted: false, status: "ACTIVE" } },
		]);
	});
});

describe("PrismaWebhookEventStore", () => {
	const prisma = new RecordingPrisma();
	const events = new PrismaWebhookEventStore(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("appends an event and finds it, fanned out or not, or none", async () => {
		const row = { id: EVENT, tenantId: TENANT, eventType: "webhook.test", apiVersion: "2026-11-01", payload: { message: "hi" }, occurredAt: BigInt(NOW), fannedOutAt: null };
		prisma.answer("webhookEvent.findUnique", row, { ...row, fannedOutAt: BigInt(LATER) }, null);

		await events.append({ id: EVENT, tenantId: TENANT, draft: { type: "webhook.test", data: { endpointId: ENDPOINT, message: "hi" } }, occurredAt: NOW });

		await expect(events.find(EVENT)).resolves.toMatchObject({ id: EVENT, occurredAt: NOW, fannedOutAt: null });
		await expect(events.find(EVENT)).resolves.toMatchObject({ fannedOutAt: LATER });
		await expect(events.find(EVENT)).resolves.toBeNull();
		expect(prisma.argsOf("webhookEvent.createMany")).toMatchObject([{ data: [{ id: EVENT, eventType: "webhook.test", occurredAt: BigInt(NOW) }] }]);
	});

	it("lists the events not yet fanned out, and marks one once", async () => {
		prisma.answer("webhookEvent.findMany", [{ id: EVENT }]).answer("webhookEvent.updateMany", { count: 1 }, { count: 0 });

		await expect(events.unfannedIdsBefore(LATER, BATCH)).resolves.toStrictEqual([EVENT]);
		await expect(events.markFannedOut(EVENT, NOW)).resolves.toBe(true);
		await expect(events.markFannedOut(EVENT, NOW)).resolves.toBe(false);
	});

	it("purges old events in batches, reading nothing more when none are left", async () => {
		prisma.answer("webhookEvent.findMany", [{ id: EVENT }], []).answer("webhookEvent.deleteMany", { count: 1 });

		await expect(events.purgeCreatedBefore(LATER, BATCH)).resolves.toBe(1);
		await expect(events.purgeCreatedBefore(LATER, BATCH)).resolves.toBe(0);
		expect(prisma.argsOf("webhookEvent.deleteMany")).toStrictEqual([{ where: { id: { in: [EVENT] } } }]);
	});
});

describe("PrismaWebhookDeliveryRepository", () => {
	const prisma = new RecordingPrisma();
	const deliveries = new PrismaWebhookDeliveryRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("creates pending deliveries once per endpoint and event, writing nothing for none", async () => {
		await deliveries.createPending([]);
		await deliveries.createPending([{ id: DELIVERY, tenantId: TENANT, endpointId: ENDPOINT, eventId: EVENT, eventType: "claim.created", dueAt: NOW }]);

		expect(prisma.argsOf("webhookDelivery.createMany")).toMatchObject([{ data: [{ id: DELIVERY, status: "PENDING", nextAttemptAt: BigInt(NOW) }], skipDuplicates: true }]);
	});

	it("finds deliveries in a tenant or by id, and an event's untried ones", async () => {
		prisma
			.answer("webhookDelivery.findMany", [{ id: DELIVERY }])
			.answer("webhookDelivery.findFirst", DELIVERY_ROW, null)
			.answer("webhookDelivery.findUnique", DELIVERED_ROW, null);

		await expect(deliveries.pendingIdsOfEvent(EVENT)).resolves.toStrictEqual([DELIVERY]);
		await expect(deliveries.findInTenant(TENANT, DELIVERY)).resolves.toMatchObject({ id: DELIVERY, nextAttemptAt: NOW });
		await expect(deliveries.findInTenant(TENANT, DELIVERY)).resolves.toBeNull();
		await expect(deliveries.findById(OTHER_DELIVERY)).resolves.toMatchObject({ id: OTHER_DELIVERY, nextAttemptAt: null });
		await expect(deliveries.findById(OTHER_DELIVERY)).resolves.toBeNull();
	});

	it("claims, records, cancels and requeues only from the state each was read in", async () => {
		prisma.answer("webhookDelivery.updateMany", { count: 1 }).answer("webhookDelivery.findMany", [{ id: DELIVERY }]);

		await expect(deliveries.claim(DELIVERY, NOW, LATER)).resolves.toBe(true);
		await expect(
			deliveries.recordAttempt(
				DELIVERY,
				0,
				{ status: "SUCCEEDED", attempts: 1, deliveredAt: LATER, nextAttemptAt: null },
				{ at: LATER, statusCode: 200, error: null, durationMs: 12 },
			),
		).resolves.toBe(true);
		await expect(
			deliveries.recordAttempt(
				DELIVERY,
				1,
				{ status: "FAILED", attempts: 2, deliveredAt: null, nextAttemptAt: LATER },
				{ at: LATER, statusCode: 500, error: "HTTP 500", durationMs: 9 },
			),
		).resolves.toBe(true);
		await expect(deliveries.cancel(DELIVERY, "endpoint removed", NOW)).resolves.toBe(true);
		await expect(deliveries.requeue(DELIVERY, "DEAD", NOW)).resolves.toBe(true);
		await expect(deliveries.dueIds(NOW, BATCH)).resolves.toStrictEqual([DELIVERY]);

		expect(prisma.argsOf("webhookDelivery.updateMany")).toMatchObject([
			{ where: { id: DELIVERY, status: { in: ["PENDING", "FAILED"] }, nextAttemptAt: { lte: BigInt(NOW) } }, data: { nextAttemptAt: BigInt(LATER) } },
			{ where: { attempts: 0 }, data: { status: "SUCCEEDED", deliveredAt: BigInt(LATER), nextAttemptAt: null } },
			{ where: { attempts: 1 }, data: { status: "FAILED", deliveredAt: null, nextAttemptAt: BigInt(LATER) } },
			{ data: { status: "CANCELLED", lastError: "endpoint removed" } },
			{ where: { status: "DEAD" }, data: { status: "PENDING", attempts: 0 } },
		]);
	});
});

describe("PrismaWebhooksReadRepository", () => {
	const prisma = new RecordingPrisma();
	const reads = new PrismaWebhooksReadRepository(new PrismaReadExecutor(prisma.transactions()));

	beforeEach(() => {
		prisma.reset();
	});

	it("lists endpoints page after page by status, and finds one or none", async () => {
		prisma
			.answer("webhookEndpoint.findMany", [ENDPOINT_ROW], [{ ...ENDPOINT_ROW, id: OTHER_ENDPOINT }])
			.answer("webhookEndpoint.count", 2)
			.answer("webhookEndpoint.findFirst", ENDPOINT_ROW, null);

		const first = await reads.listEndpoints(MEMBER, TENANT, WebhookEndpointListQuerySchema.parse({ limit: "1", filter: { status: { eq: "ACTIVE" } } }));
		const next = await reads.listEndpoints(MEMBER, TENANT, WebhookEndpointListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: ENDPOINT }]);
		expect(next.items).toMatchObject([{ id: OTHER_ENDPOINT }]);
		await expect(reads.findEndpoint(MEMBER, TENANT, ENDPOINT)).resolves.toMatchObject({ id: ENDPOINT });
		await expect(reads.findEndpoint(MEMBER, TENANT, ENDPOINT)).resolves.toBeNull();
	});

	it("lists deliveries page after page by status, type and endpoint, and finds one or none", async () => {
		prisma.answer("webhookDelivery.findMany", [DELIVERY_ROW], [DELIVERED_ROW]).answer("webhookDelivery.count", 2).answer("webhookDelivery.findFirst", DELIVERED_ROW, null);
		const filter = { status: { eq: "PENDING" }, eventType: { eq: "claim.created" }, endpointId: { eq: ENDPOINT } };

		const first = await reads.listDeliveries(MEMBER, TENANT, WebhookDeliveryListQuerySchema.parse({ limit: "1", filter }));
		const next = await reads.listDeliveries(MEMBER, TENANT, WebhookDeliveryListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: DELIVERY, endpointUrl: "https://hooks.example.com/in", deliveredAt: null }]);
		expect(next.items).toMatchObject([{ id: OTHER_DELIVERY, deliveredAt: LATER, lastAttemptAt: LATER }]);
		await expect(reads.findDelivery(MEMBER, TENANT, OTHER_DELIVERY)).resolves.toMatchObject({ status: "SUCCEEDED" });
		await expect(reads.findDelivery(MEMBER, TENANT, OTHER_DELIVERY)).resolves.toBeNull();
	});
});

describe("WebhooksScopeFactory", () => {
	it("builds the webhooks scope on one transaction, with notify() on it", () => {
		const events = new TransactionalEventCollector();
		const notifications: NotificationsTransactionalPorts["notifications"] = { notify: () => Promise.resolve({ duplicate: true }) };
		const scope = new WebhooksScopeFactory({ create: (): Pick<NotificationsTransactionalPorts, "notifications"> => ({ notifications }) }).create(
			new RecordingPrisma().client,
			events,
		);

		expect(scope.notify).toBe(notifications);
		expect(scope.events).toBe(events);
		expect(scope.deliveries).toBeInstanceOf(PrismaWebhookDeliveryRepository);
	});
});
