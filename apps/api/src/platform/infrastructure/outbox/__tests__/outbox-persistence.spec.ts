import type { Prisma } from "@prisma/client";
import type { Job } from "bullmq";
import { beforeEach, describe, expect, it } from "vitest";

import { NOTIFICATION_EMAIL_REQUESTED_EVENT_TYPE, QUEUE_JOB_OPTIONS, QUEUE_NAMES } from "@workspace/shared";

import { RecordingPrisma, interpolatedSql } from "../../../../../e2e/support/recording-prisma";
import type { SystemDatabaseContext } from "../../../../prisma/tenant-context";
import { fakeMaintenanceQueue } from "../../jobs/__tests__/fake-maintenance-queue";
import { MaintenanceSchedulerRegistry } from "@kit/jobs";
import { OutboxDispatchRepository } from "../outbox-dispatch.repository";
import type { OutboxDispatchStore } from "@kit/outbox";
import type { ApiOutboxRoute } from "../outbox-routes";
import { OutboxEmailRouteRegistry, type OutboxEmailRequestTarget } from "../outbox-email-relay";
import { OutboxEmailRelayService } from "../outbox-email-relay.service";
import { OUTBOX_PUBLISH_OPERATION } from "../outbox-operations";
import { OutboxPublishProcessor, OutboxQueueScheduler } from "../outbox-queue.processors";
import { OUTBOX_RETENTION_OPERATION } from "../outbox-retention.constants";
import { OutboxRetentionRepository } from "../outbox-retention.repository";

const NOW = 1_790_000_000_000;
const LEASE_MS = 30_000;

/** A claimed row as `RETURNING` hands it back. */
function returnedRow(id: string, createdAt: number): Readonly<Record<string, string | number | bigint | null | object>> {
	return { id, topic: "platform.sessions", partitionKey: null, attempts: 0, payload: { type: "session.action" }, createdAt: BigInt(createdAt) };
}

let prisma: RecordingPrisma;
let contexts: SystemDatabaseContext[];
let transactions: { withSystemOperation<T>(context: SystemDatabaseContext, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> };

beforeEach(() => {
	prisma = new RecordingPrisma();
	contexts = [];
	transactions = {
		withSystemOperation: <T>(context: SystemDatabaseContext, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
			contexts.push(context);
			return work(prisma.client);
		},
	};
});

describe("OutboxDispatchRepository", () => {
	it("claims due rows on any route by default, oldest first and by id within one instant", async () => {
		prisma.answer("$queryRaw", [returnedRow("b", NOW), returnedRow("c", NOW - 1), returnedRow("a", NOW)]);

		const rows = await new OutboxDispatchRepository(transactions).claimDue(10, NOW, LEASE_MS);

		expect(rows.map((row) => row.id)).toStrictEqual(["c", "a", "b"]);
		expect(interpolatedSql(prisma.firstCall("$queryRaw"))).toStrictEqual([""]);
		expect(contexts.map((context) => context.operation)).toStrictEqual([OUTBOX_PUBLISH_OPERATION]);
	});

	it("keeps each relay's claim on its own route", async () => {
		const repository = new OutboxDispatchRepository(transactions);

		await repository.claimDue(10, NOW, LEASE_MS, "kafka");
		await repository.claimDue(10, NOW, LEASE_MS, "email");

		const [kafka, email] = prisma.callsTo("$queryRaw");
		expect(interpolatedSql(kafka ?? [])).toStrictEqual(['AND "eventType" <> ?']);
		expect(interpolatedSql(email ?? [])).toStrictEqual(['AND "eventType" = ?']);
	});

	it("claims one email request by id, or nothing when another claim won it", async () => {
		prisma.answer("$queryRaw", [returnedRow("email-1", NOW)], []);
		const repository = new OutboxDispatchRepository(transactions);

		await expect(repository.claimById("email-1", NOW, LEASE_MS)).resolves.toStrictEqual({
			id: "email-1",
			topic: "platform.sessions",
			partitionKey: null,
			attempts: 0,
			payload: { type: "session.action" },
		});
		await expect(repository.claimById("email-1", NOW, LEASE_MS)).resolves.toBeNull();
		expect(prisma.firstCall("$queryRaw")).toContain(NOTIFICATION_EMAIL_REQUESTED_EVENT_TYPE);
	});

	it("marks, retries, releases and dead-letters PENDING rows only, bounding the stored error, and skips an empty batch", async () => {
		const repository = new OutboxDispatchRepository(transactions);
		const hugeError = "x".repeat(5_000);

		await repository.markPublished([], NOW);
		await repository.release([], NOW, NOW);
		await repository.markPublished(["a", "b"], NOW);
		await repository.scheduleRetry("a", 2, hugeError, NOW + LEASE_MS, NOW);
		await repository.release(["c"], NOW + LEASE_MS, NOW);
		await repository.markDeadLettered("d", 9, "gave up", NOW);

		expect(prisma.argsOf("outboxEvent.updateMany")).toStrictEqual([
			{ where: { id: { in: ["a", "b"] }, status: "PENDING" }, data: { status: "PUBLISHED", publishedAt: NOW, lastError: null, updatedAt: NOW } },
			{ where: { id: "a", status: "PENDING" }, data: { attempts: 2, lastError: "x".repeat(4_000), availableAt: NOW + LEASE_MS, updatedAt: NOW } },
			{ where: { id: { in: ["c"] }, status: "PENDING" }, data: { availableAt: NOW + LEASE_MS, updatedAt: NOW } },
			{ where: { id: "d", status: "PENDING" }, data: { status: "FAILED", attempts: 9, lastError: "gave up", updatedAt: NOW } },
		]);
	});

	it("reads the backlog, with no oldest row when nothing is pending", async () => {
		prisma.answer(
			"$queryRaw",
			[{ pendingCount: BigInt(3), oldestPendingCreatedAt: BigInt(NOW), deadLetteredCount: BigInt(1) }],
			[{ pendingCount: BigInt(0), oldestPendingCreatedAt: null, deadLetteredCount: BigInt(0) }],
		);
		const repository = new OutboxDispatchRepository(transactions);

		await expect(repository.readBacklog()).resolves.toStrictEqual({ pendingCount: 3, oldestPendingCreatedAt: NOW, deadLetteredCount: 1 });
		await expect(repository.readBacklog()).resolves.toStrictEqual({ pendingCount: 0, oldestPendingCreatedAt: null, deadLetteredCount: 0 });
	});
});

describe("OutboxRetentionRepository", () => {
	it("deletes one batch of settled rows by their settle time, re-checking it on delete, and nothing when none settled", async () => {
		prisma.answer("outboxEvent.findMany", [{ id: "a" }, { id: "b" }], []);
		prisma.answer("outboxEvent.deleteMany", { count: 2 });
		const repository = new OutboxRetentionRepository(transactions);
		const cutoff = BigInt(NOW);

		await expect(repository.deleteSettledBefore("PUBLISHED", NOW, 100)).resolves.toBe(2);
		await expect(repository.deleteSettledBefore("FAILED", NOW, 100)).resolves.toBe(0);

		expect(prisma.argsOf("outboxEvent.findMany")).toStrictEqual([
			{ where: { status: "PUBLISHED", createdAt: { lt: cutoff }, publishedAt: { lt: cutoff } }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true } },
			{ where: { status: "FAILED", createdAt: { lt: cutoff }, updatedAt: { lt: cutoff } }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true } },
		]);
		expect(prisma.argsOf("outboxEvent.deleteMany")).toStrictEqual([{ where: { id: { in: ["a", "b"] }, status: "PUBLISHED", publishedAt: { lt: cutoff } } }]);
		expect(contexts.map((context) => context.operation)).toStrictEqual([OUTBOX_RETENTION_OPERATION, OUTBOX_RETENTION_OPERATION]);
	});
});

describe("OutboxEmailRelayService", () => {
	it("relays nothing while no email target is registered, and claims through the store once one is", async () => {
		const routes = new OutboxEmailRouteRegistry();
		const relay = new OutboxEmailRelayService(new OutboxDispatchRepository(transactions), routes);

		await expect(relay.relayDue()).resolves.toBeNull();
		await expect(relay.relayOne("email-1")).resolves.toBe("no_target");

		const target: OutboxEmailRequestTarget = { handOff: (): Promise<void> => Promise.resolve() };
		routes.register(target);
		await expect(relay.relayDue()).resolves.toStrictEqual({ claimed: 0, handedOff: 0, retried: 0, deadLettered: 0, released: 0 });
		await expect(relay.relayOne("email-1")).resolves.toBe("not_claimed");
	});
});

describe("OutboxQueueScheduler", () => {
	it("schedules the sweep only when BullMQ runs", () => {
		const queue = fakeMaintenanceQueue();
		const registry = new MaintenanceSchedulerRegistry(QUEUE_JOB_OPTIONS.maintenance);
		const added: string[] = [];
		const schedulers = {
			add: (...args: Parameters<MaintenanceSchedulerRegistry["add"]>): void => {
				const [, definition] = args;
				added.push(`${definition.queueName}/${definition.schedulerId}/${String(definition.everyMs)}`);
				registry.add(...args);
			},
		};

		new OutboxQueueScheduler(schedulers, { useBullMq: false }, queue).onModuleInit();
		new OutboxQueueScheduler(schedulers, { useBullMq: true }, queue).onModuleInit();

		expect(added).toStrictEqual([`${QUEUE_NAMES.outboxPublish}/outbox-publish/5000`]);
	});
});

describe("OutboxPublishProcessor", () => {
	const SWEEP: Pick<Job, "data"> = { data: {} };
	const EMAIL_SUMMARY = { claimed: 1, handedOff: 1, retried: 0, deadLettered: 0, released: 0 };
	const NOTHING_DUE: OutboxDispatchStore<ApiOutboxRoute> = {
		claimDue: () => Promise.resolve([]),
		markPublished: () => Promise.resolve(),
		scheduleRetry: () => Promise.resolve(),
		release: () => Promise.resolve(),
		markDeadLettered: () => Promise.resolve(),
		readBacklog: () => Promise.resolve({ pendingCount: 0, oldestPendingCreatedAt: null, deadLetteredCount: 0 }),
	};

	function processor(useKafka: boolean, kafkaEnabled: boolean): OutboxPublishProcessor {
		return new OutboxPublishProcessor(
			{ onModuleInit: (): void => undefined },
			{ useKafka },
			NOTHING_DUE,
			{ isEnabled: (): boolean => kafkaEnabled, publish: () => Promise.resolve() },
			{ relayDue: () => Promise.resolve(EMAIL_SUMMARY) },
		);
	}

	it("sweeps Kafka rows only while Kafka is configured and its producer enabled, and relays email requests either way", async () => {
		await expect(processor(true, true).process(SWEEP)).resolves.toStrictEqual({
			kafka: { claimed: 0, published: 0, retried: 0, deadLettered: 0, released: 0 },
			email: EMAIL_SUMMARY,
		});
		await expect(processor(true, false).process(SWEEP)).resolves.toStrictEqual({ kafka: null, email: EMAIL_SUMMARY });
		await expect(processor(false, true).process(SWEEP)).resolves.toStrictEqual({ kafka: null, email: EMAIL_SUMMARY });
	});

	it("refuses a sweep job that carries data", async () => {
		await expect(processor(false, false).process({ data: { unexpected: true } })).rejects.toThrow();
	});
});
