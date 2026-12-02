import { createServer, type Server } from "node:http";

import type { Prisma } from "@prisma/client";
import { ReceivedWebhookListQuerySchema, RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { RecordingPrisma } from "../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../e2e/support/test-api-env";
import type { ActorContext } from "../../../platform/application/actor-context";
import { InTransactionEventRegistry } from "../../../platform/application/events/in-transaction-event-registry";
import type { NotificationsTransactionalPorts } from "../../notifications/public-api";
import type { ReceivedWebhookFacts } from "../inbound/application/ports/received-webhook-store.port";
import { HttpWebhookFailureReader } from "../inbound/infrastructure/adapters/http-webhook-failure.reader";
import { PrismaReceivedWebhookReadRepository } from "../inbound/infrastructure/persistence/prisma-received-webhook.read-repository";
import { PrismaReceivedWebhookStore } from "../inbound/infrastructure/persistence/prisma-received-webhook.store";
import { WebhooksNotConfiguredError } from "../outbound/domain/errors/webhooks.errors";
import { GuardedWebhookSender } from "../outbound/infrastructure/adapters/guarded-webhook-sender";
import { WebhookSecretCipher, WebhookSecretUnreadableError } from "../outbound/infrastructure/adapters/webhook-secret.cipher";
import { WebhookIdsAdapter } from "../outbound/infrastructure/adapters/webhook-ids.adapter";
import { WebhooksOutboundRegistrations } from "../outbound/infrastructure/webhooks-outbound-registrations";

const NOW = 1_800_000_000_000;
const LATER = 1_800_000_060_000;
const ROW_ID = "0193f2c4-0000-7000-8000-00000000aa01";
const SHA = "a".repeat(64);
/** The status the loopback endpoint answers with. */
const NO_CONTENT = 204;
/** A refused request's status. */
const UNAUTHORIZED = 401;
const STAFF: ActorContext = {
	kind: "user",
	userId: "staff-1",
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
/** A TCP server's bound address: its port. */
const BoundPortSchema = z.object({ port: z.number().int().positive() });
const FACTS: ReceivedWebhookFacts = {
	provider: "CHIP",
	payloadSha256: SHA,
	payloadBytes: 10,
	headers: { "content-type": "application/json" },
	correlationId: "corr-1",
	receivedAt: NOW,
};
const CLAIM = { ...FACTS, providerDeliveryId: "pur_1:paid", eventType: "paid", staleClaimBefore: NOW };
const ROW = {
	id: ROW_ID,
	createdAt: BigInt(NOW),
	createdBy: null,
	updatedAt: BigInt(NOW),
	updatedBy: null,
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
	provider: "CHIP",
	providerDeliveryId: "pur_1:paid",
	eventType: "paid",
	verification: "VALID",
	outcome: "RECORDED",
	httpStatus: 200,
	payloadSha256: SHA,
	payloadBytes: 10,
	headers: { "content-type": "application/json" },
	correlationId: "corr-1",
	errorSummary: null,
	attempts: 1,
	duplicateCount: 0,
	receivedAt: BigInt(NOW),
	lastReceivedAt: BigInt(NOW),
	claimedAt: BigInt(NOW),
	completedAt: BigInt(LATER),
};

describe("PrismaReceivedWebhookStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaReceivedWebhookStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("logs a refused request as rejected", async () => {
		await store.recordRefused({ ...FACTS, verification: "INVALID", httpStatus: UNAUTHORIZED, errorSummary: "bad signature" });

		expect(prisma.argsOf("receivedWebhook.create")).toMatchObject([{ data: { provider: "CHIP", outcome: "REJECTED", verification: "INVALID", completedAt: BigInt(NOW) } }]);
	});

	it("claims a new delivery, and tells a redelivery in flight from one already answered", async () => {
		prisma.answer("$queryRaw", [{ id: ROW_ID }], [], [{ id: ROW_ID, outcome: "PROCESSING" }], [], [{ id: ROW_ID, outcome: "RECORDED" }]);

		await expect(store.claim(CLAIM)).resolves.toStrictEqual({ kind: "claimed", id: ROW_ID });
		await expect(store.claim(CLAIM)).resolves.toStrictEqual({ kind: "in_flight", id: ROW_ID });
		await expect(store.claim(CLAIM)).resolves.toStrictEqual({ kind: "duplicate", id: ROW_ID });
	});

	it("fails loudly when a conflicting delivery's row has vanished", async () => {
		prisma.answer("$queryRaw", []);

		await expect(store.claim(CLAIM)).rejects.toThrow("conflicted but was not found");
	});

	it("records an outcome, keeping the event type when none was learned, and prunes old rows", async () => {
		prisma.answer("receivedWebhook.deleteMany", { count: 3 });

		await store.complete({ id: ROW_ID, outcome: "RECORDED", httpStatus: 200, eventType: "paid", errorSummary: null, completedAt: LATER });
		await store.complete({ id: ROW_ID, outcome: "FAILED", httpStatus: 500, eventType: null, errorSummary: "boom", completedAt: LATER });

		await expect(store.prune(NOW)).resolves.toBe(3);
		expect(prisma.argsOf("receivedWebhook.updateMany")).toStrictEqual([
			{ where: { id: ROW_ID }, data: { outcome: "RECORDED", httpStatus: 200, errorSummary: null, completedAt: BigInt(LATER), eventType: "paid" } },
			{ where: { id: ROW_ID }, data: { outcome: "FAILED", httpStatus: 500, errorSummary: "boom", completedAt: BigInt(LATER) } },
		]);
		expect(prisma.argsOf("receivedWebhook.deleteMany")).toStrictEqual([{ where: { lastReceivedAt: { lt: BigInt(NOW) } } }]);
	});
});

describe("PrismaReceivedWebhookReadRepository", () => {
	const prisma = new RecordingPrisma();
	const reads = new PrismaReceivedWebhookReadRepository(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("lists page after page, filtered and searched", async () => {
		prisma.answer("receivedWebhook.findMany", [ROW], [{ ...ROW, id: "0193f2c4-0000-7000-8000-00000000aa02", completedAt: null }]).answer("receivedWebhook.count", 2);
		const filter = { provider: { eq: "CHIP" }, outcome: { eq: "RECORDED" }, verification: { eq: "VALID" }, receivedAt: { gte: String(NOW) } };

		const first = await reads.list(STAFF, ReceivedWebhookListQuerySchema.parse({ limit: "1", search: "pur_1", filter }));
		const next = await reads.list(STAFF, ReceivedWebhookListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: ROW_ID, completedAt: LATER }]);
		expect(next.items).toMatchObject([{ completedAt: null }]);
		const [filteredCount] = prisma.argsOf("receivedWebhook.count");
		expect(filteredCount).toMatchObject({ where: { AND: [{ provider: { equals: "CHIP" } }, {}, {}, {}, { OR: [{}, {}, { correlationId: { equals: "pur_1" } }] }] } });
	});

	it("reads one delivery's detail, or none", async () => {
		prisma.answer("receivedWebhook.findUnique", { ...ROW, claimedAt: null }, null);

		await expect(reads.findById(STAFF, ROW_ID)).resolves.toMatchObject({ id: ROW_ID, payloadSha256: SHA, claimedAt: null, headers: { "content-type": "application/json" } });
		await expect(reads.findById(STAFF, ROW_ID)).resolves.toBeNull();
	});
});

describe("HttpWebhookFailureReader", () => {
	it("answers a domain error with its mapped status, and anything else as an unexposed 500", () => {
		const reader = new HttpWebhookFailureReader();

		expect(reader.read(new WebhooksNotConfiguredError()).summary).toMatch(/^WEBHOOKS_NOT_CONFIGURED: /u);
		const unexpected = reader.read(new Error("secret internals"));
		expect(unexpected.httpStatus).toBe(500);
		expect(unexpected.summary).not.toContain("secret internals");
		expect(unexpected.summary.length).toBeLessThanOrEqual(RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH);
	});
});

describe("the outbound webhook infrastructure", () => {
	let server: Server | null = null;

	afterEach(async () => {
		await new Promise<void>((resolve: () => void): void => {
			if (server === null) {
				resolve();
				return;
			}
			server.close((): void => {
				resolve();
			});
		});
		server = null;
	});

	it("registers the four catalog producers", () => {
		const handlers = new InTransactionEventRegistry<Prisma.TransactionClient>();

		new WebhooksOutboundRegistrations(
			handlers,
			{
				create: (): Pick<NotificationsTransactionalPorts, "notifications"> => {
					throw new Error("not built while registering");
				},
			},
			new WebhookIdsAdapter(),
		).onModuleInit();

		expect(handlers.snapshot()).toHaveLength(4);
	});

	it("posts a delivery through the guarded client to a loopback endpoint the deployment allows", async () => {
		const received: string[] = [];
		const listening = createServer((request, response): void => {
			request.on("data", (chunk: Buffer): void => {
				received.push(chunk.toString("utf8"));
			});
			request.on("end", (): void => {
				response.writeHead(NO_CONTENT).end();
			});
		});
		server = listening;
		await new Promise<void>((resolve: () => void): void => {
			listening.listen(0, "127.0.0.1", resolve);
		});
		const { port } = BoundPortSchema.parse(listening.address());
		const sender = new GuardedWebhookSender({ webhooks: { ...createTestTypedConfig().webhooks, allowLoopbackUrls: true } });

		await expect(sender.send({ url: `http://127.0.0.1:${String(port)}/hook`, body: '{"ok":true}', headers: { "content-type": "application/json" } })).resolves.toMatchObject({
			succeeded: true,
			statusCode: NO_CONTENT,
			error: null,
		});
		expect(received.join("")).toBe('{"ok":true}');
	});

	it("refuses a key that is not 32 bytes", () => {
		const cipher = new WebhookSecretCipher({ webhooks: { ...createTestTypedConfig().webhooks, secretEncryptionKeys: { 1: Buffer.from("short").toString("base64") } } });

		expect(() => cipher.create("0193f2c4-0000-7000-8000-0000000e0001")).toThrow(WebhookSecretUnreadableError);
	});
});
