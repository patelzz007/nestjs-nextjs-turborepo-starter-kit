import { EmailLogListQuerySchema } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { systemActor } from "../../../../../platform/application/actor-context";
import { EmailLog } from "../../../domain/aggregates/email-log.aggregate";
import type { DeliveryEventRecord } from "../../../domain/repositories/email-log.repository";
import { PrismaEmailLogReadRepository, buildEmailLogListOrder, buildEmailLogListWhere } from "../prisma-email-log.read-repository";
import { PrismaEmailLogRepository } from "../prisma-email-log.repository";

const NOW = 1_800_000_000_000;
const LOG_ID = "55555555-5555-4555-8555-555555555555";
const LONG_ERROR = "x".repeat(2_500);

function event(overrides: Partial<DeliveryEventRecord> = {}): DeliveryEventRecord {
	return {
		webhookId: "wh-1",
		eventType: "email.delivered",
		resendId: "re-1",
		taggedEmailLogId: undefined,
		status: "delivered",
		allowedFrom: ["sent"],
		detail: undefined,
		occurredAt: NOW,
		...overrides,
	};
}

function pendingLog(): EmailLog {
	return EmailLog.rehydrate({ id: LOG_ID, templateKey: "welcome", to: "ann@example.com", status: "pending" });
}

describe("PrismaEmailLogRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaEmailLogRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
		vi.useFakeTimers({ now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("inserts a log with only the optional columns it was given, bounding a long error", async () => {
		await repository.insert(LOG_ID, { templateKey: "welcome", to: "ann@example.com", subject: "Hi", status: "pending" });
		await repository.insert(LOG_ID, {
			templateKey: "welcome",
			to: "ann@example.com",
			subject: "Hi",
			status: "failed",
			resendId: "re-1",
			error: LONG_ERROR,
			metadata: { mode: "noop" },
		});

		expect(prisma.argsOf("emailLog.createMany")).toEqual([
			{ data: [{ id: LOG_ID, templateKey: "welcome", to: "ann@example.com", subject: "Hi", status: "pending" }] },
			{
				data: [
					{
						id: LOG_ID,
						templateKey: "welcome",
						to: "ann@example.com",
						subject: "Hi",
						status: "failed",
						resendId: "re-1",
						error: "x".repeat(2_000),
						metadata: { mode: "noop" },
					},
				],
			},
		]);
	});

	it("rehydrates a log by id", async () => {
		prisma.answer("emailLog.findUnique", { id: LOG_ID, templateKey: "welcome", to: "ann@example.com", status: "sent" }, null);

		await expect(repository.findById(LOG_ID)).resolves.toMatchObject({ id: LOG_ID, concurrencyToken: "sent" });
		await expect(repository.findById(LOG_ID)).resolves.toBeNull();
	});

	it("marks a log sent from the status it was read in", async () => {
		prisma.answer("emailLog.updateMany", { count: 1 });

		await expect(repository.finalizeSent(pendingLog(), "re-1")).resolves.toBe(true);
		expect(prisma.argsOf("emailLog.updateMany")).toEqual([{ where: { id: LOG_ID, status: "pending" }, data: { status: "sent", resendId: "re-1", updatedAt: NOW } }]);
	});

	it("only fills the provider id when a webhook moved the log first, and stores nothing without one", async () => {
		prisma.answer("emailLog.updateMany", { count: 0 }, { count: 1 }, { count: 0 }, { count: 0 }, { count: 0 });

		await expect(repository.finalizeSent(pendingLog(), "re-1")).resolves.toBe(true);
		await expect(repository.finalizeSent(pendingLog(), "re-1")).resolves.toBe(false);
		await expect(repository.finalizeSent(pendingLog(), null)).resolves.toBe(false);
		expect(prisma.argsOf("emailLog.updateMany")).toContainEqual({
			where: { id: LOG_ID, resendId: null, status: { not: "failed" } },
			data: { resendId: "re-1", updatedAt: NOW },
		});
		expect(prisma.callsTo("emailLog.updateMany")).toHaveLength(5);
	});

	it("marks a log failed with a bounded error", async () => {
		prisma.answer("emailLog.updateMany", { count: 1 }, { count: 0 });

		await expect(repository.finalizeFailed(pendingLog(), LONG_ERROR)).resolves.toBe(true);
		await expect(repository.finalizeFailed(pendingLog(), "boom")).resolves.toBe(false);
		expect(prisma.argsOf("emailLog.updateMany")).toContainEqual({
			where: { id: LOG_ID, status: "pending" },
			data: { status: "failed", error: "x".repeat(2_000), updatedAt: NOW },
		});
	});

	describe("recordDeliveryEvent", () => {
		it("reports a redelivered webhook as a duplicate before applying anything", async () => {
			await expect(repository.recordDeliveryEvent(event())).resolves.toEqual({ kind: "duplicate" });
			expect(prisma.operations()).toEqual(["emailDeliveryEvent.createMany"]);
		});

		it("applies an event to the tagged log, filling the provider id and a bounded detail", async () => {
			prisma.answer("emailDeliveryEvent.createMany", { count: 1 }).answer("emailLog.findUnique", { id: LOG_ID }).answer("emailLog.updateMany", { count: 1 });

			const result = await repository.recordDeliveryEvent(event({ taggedEmailLogId: LOG_ID, detail: LONG_ERROR, status: "bounced" }));

			expect(result).toEqual({ kind: "recorded", outcome: "applied", emailLogId: LOG_ID });
			expect(prisma.argsOf("emailDeliveryEvent.createMany")).toEqual([
				{
					data: [{ webhookId: "wh-1", eventType: "email.delivered", resendId: "re-1", status: "bounced", detail: LONG_ERROR, occurredAt: NOW, outcome: "ignored" }],
					skipDuplicates: true,
				},
			]);
			expect(prisma.argsOf("emailLog.updateMany")).toEqual([
				{
					where: { id: LOG_ID, status: { in: ["sent"] }, OR: [{ lastEventAt: null }, { lastEventAt: { lte: BigInt(NOW) } }] },
					data: { status: "bounced", lastEventAt: BigInt(NOW), resendId: "re-1", error: "x".repeat(2_000), updatedAt: NOW },
				},
			]);
			expect(prisma.argsOf("emailDeliveryEvent.update")).toEqual([{ where: { webhookId: "wh-1" }, data: { emailLogId: LOG_ID, outcome: "applied" } }]);
		});

		it("falls back to the provider id when the tag names no log, and reports a stale event", async () => {
			prisma.answer("emailDeliveryEvent.createMany", { count: 1 }).answer("emailLog.findFirst", { id: LOG_ID });

			const result = await repository.recordDeliveryEvent(event({ taggedEmailLogId: "unknown" }));

			expect(result).toEqual({ kind: "recorded", outcome: "stale", emailLogId: LOG_ID });
			expect(prisma.argsOf("emailLog.findFirst")).toEqual([{ where: { resendId: "re-1" }, select: { id: true } }]);
			expect(prisma.argsOf("emailLog.updateMany")).toMatchObject([{ data: { status: "delivered", resendId: "re-1", updatedAt: NOW } }]);
		});

		it("records an unmatched event and an ignored tracking event", async () => {
			prisma.answer("emailDeliveryEvent.createMany", { count: 1 }).answer("emailLog.findFirst", null, { id: LOG_ID });

			await expect(repository.recordDeliveryEvent(event())).resolves.toEqual({ kind: "recorded", outcome: "unmatched", emailLogId: null });
			await expect(repository.recordDeliveryEvent(event({ status: undefined, eventType: "email.opened" }))).resolves.toEqual({
				kind: "recorded",
				outcome: "ignored",
				emailLogId: LOG_ID,
			});
			expect(prisma.argsOf("emailDeliveryEvent.createMany")).toMatchObject([{ data: [{ status: "delivered" }] }, { data: [{ status: null, detail: null }] }]);
			expect(prisma.operations()).not.toContain("emailLog.updateMany");
		});
	});
});

describe("email log list", () => {
	it("filters by status, template, time and search", () => {
		const query = EmailLogListQuerySchema.parse({
			filter: { status: { eq: "sent" }, templateKey: { eq: "welcome" }, createdAt: { gte: String(NOW) } },
			search: "ann",
		});

		expect(buildEmailLogListWhere(query)).toEqual({
			AND: [
				{ status: { equals: "sent" } },
				{ templateKey: { equals: "welcome", mode: "insensitive" } },
				{ createdAt: { gte: NOW } },
				{
					OR: [
						{ to: { contains: "ann", mode: "insensitive" } },
						{ subject: { contains: "ann", mode: "insensitive" } },
						{ templateKey: { contains: "ann", mode: "insensitive" } },
					],
				},
			],
		});
		expect(buildEmailLogListWhere(EmailLogListQuerySchema.parse({}))).toEqual({ AND: [] });
	});

	it("orders by every sortable column with the id as tie-breaker", () => {
		expect(buildEmailLogListOrder(EmailLogListQuerySchema.parse({ sort: "subject,-to,status" })).orderBy).toEqual([
			{ subject: "asc" },
			{ to: "desc" },
			{ status: "asc" },
			{ id: "asc" },
		]);
		expect(buildEmailLogListOrder(EmailLogListQuerySchema.parse({ sort: "createdAt" })).orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
	});

	it("pages the log as the email-log system operation, continuing after a cursor", async () => {
		const prisma = new RecordingPrisma();
		const repository = new PrismaEmailLogReadRepository(prisma.transactions());
		const actor = systemActor("notifications.email_log.list", "cli", null, "test", null);
		const row = {
			id: LOG_ID,
			templateKey: "welcome",
			to: "ann@example.com",
			subject: "Hi",
			status: "sent",
			resendId: null,
			error: null,
			createdAt: BigInt(NOW),
			updatedAt: BigInt(NOW),
		};
		prisma.answer("emailLog.count", 2).answer("emailLog.findMany", [row]);

		const first = await repository.list(actor, EmailLogListQuerySchema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("emailLog.count", 1).answer("emailLog.findMany", [{ ...row, id: "66666666-6666-4666-8666-666666666666", resendId: "re-1", error: "boom" }]);
		const next = await repository.list(actor, EmailLogListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: LOG_ID, status: "sent" }]);
		expect(next.items).toMatchObject([{ resendId: "re-1", error: "boom" }]);
		expect(prisma.argsOf("emailLog.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
		expect(prisma.sqlOf("$executeRaw")).toHaveLength(1);
		expect(prisma.sqlOf("$executeRaw").join("")).toContain("set_config('app.system_operation'");
	});
});
