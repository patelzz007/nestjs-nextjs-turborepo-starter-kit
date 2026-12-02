import { HttpStatus } from "@nestjs/common";
import type { JsonValue } from "@workspace/shared";
import type { FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";

import { captureFastifyRequest } from "../../../../../e2e/support/fastify-request";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import { AuditTrailPersonalDataExportAdapter } from "../adapters/audit-trail-personal-data-export.adapter";
import { PrismaAccountErasureStore } from "../persistence/prisma-account-erasure.store";

const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000_000;
const LATER = 1_800_100_000_000;
const ACTOR: ActorContext = systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null);
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};

const PENDING_ROW = {
	id: "e-1",
	userId: USER,
	status: "PENDING",
	requestedByUserId: USER,
	reason: null,
	requestedAt: BigInt(NOW),
	scheduledFor: BigInt(LATER),
	cancelledAt: null,
	cancelledByUserId: null,
	completedAt: null,
	isDeleted: false,
};
const CANCELLED_ROW = { ...PENDING_ROW, status: "CANCELLED", cancelledAt: BigInt(LATER), cancelledByUserId: ADMIN };

describe("PrismaAccountErasureStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaAccountErasureStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads the open request, else the latest one, else none (as the person or as support)", async () => {
		prisma.answer("accountErasure.findFirst", PENDING_ROW, null, CANCELLED_ROW, null, null);

		await expect(store.latestOwn(PERSON, USER)).resolves.toMatchObject({ status: "PENDING", cancelledAt: null, completedAt: null });
		await expect(store.latestOf(ACTOR, USER)).resolves.toMatchObject({ status: "CANCELLED", cancelledAt: LATER, cancelledByUserId: ADMIN });
		await expect(store.latestOf(ACTOR, USER)).resolves.toBeNull();
	});

	it("finds an open request only", async () => {
		prisma.answer("accountErasure.findFirst", PENDING_ROW, null);

		await expect(store.findOpen(ACTOR, USER)).resolves.toMatchObject({ id: "e-1" });
		await expect(store.findOpen(ACTOR, USER)).resolves.toBeNull();
	});

	it("records, cancels and completes a request", async () => {
		prisma.answer("accountErasure.create", PENDING_ROW).answer("accountErasure.update", CANCELLED_ROW, { ...PENDING_ROW, status: "COMPLETED", completedAt: BigInt(LATER) });

		await expect(store.create(ACTOR, { id: "e-1", userId: USER, requestedByUserId: USER, reason: null, requestedAt: NOW, scheduledFor: LATER })).resolves.toMatchObject({
			requestedAt: NOW,
		});
		await expect(store.cancel(ACTOR, "e-1", ADMIN, LATER)).resolves.toMatchObject({ status: "CANCELLED" });
		await expect(store.complete(ACTOR, "e-1", LATER)).resolves.toMatchObject({ status: "COMPLETED", completedAt: LATER });

		expect(prisma.argsOf("accountErasure.create")).toMatchObject([{ data: { status: "PENDING", requestedAt: BigInt(NOW), scheduledFor: BigInt(LATER) } }]);
	});

	it("lists the requests past their grace period, oldest first", async () => {
		prisma.answer("accountErasure.findMany", [PENDING_ROW]);

		await expect(store.due(ACTOR, LATER, 10)).resolves.toHaveLength(1);
		expect(prisma.argsOf("accountErasure.findMany")).toMatchObject([{ where: { scheduledFor: { lte: BigInt(LATER) } }, orderBy: { scheduledFor: "asc" }, take: 10 }]);
	});

	it("masks the person in kept records and answers how many rows changed", async () => {
		prisma.answer("$queryRaw", [{ masked: BigInt(3) }]);

		await expect(store.maskInKeptRecords(ACTOR, USER, "ann@acme.test")).resolves.toBe(3);
		expect(prisma.sqlOf("$queryRaw")).toEqual(["SELECT public.app_mask_erased_person(?, ?) AS masked"]);
	});
});

describe("AuditTrailPersonalDataExportAdapter", () => {
	it("records the export as the request's sensitive-read row, with the summary as its body", async () => {
		const recorded: { readonly status: number; readonly body: JsonValue }[] = [];
		const adapter = new AuditTrailPersonalDataExportAdapter({
			recordSensitiveRead: (_request: FastifyRequest, status: number, body: JsonValue): Promise<void> => {
				recorded.push({ status, body });
				return Promise.resolve();
			},
		});

		await adapter.recordExport(await captureFastifyRequest({ headers: {} }), { sections: 2 });

		expect(recorded).toEqual([{ status: HttpStatus.OK, body: { sections: 2 } }]);
	});
});
