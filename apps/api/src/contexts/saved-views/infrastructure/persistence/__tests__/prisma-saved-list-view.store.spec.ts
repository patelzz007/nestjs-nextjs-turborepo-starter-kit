import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { ACCOUNT_ERASE_OPERATION } from "../../../../../platform/application/personal-data/personal-data-erasure.registry";
import type { NewSavedListView } from "../../../application/ports/saved-list-view.store";
import { PrismaSavedListViewStore } from "../prisma-saved-list-view.store";
import { savedViewsEraser } from "../saved-views-erasure";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = 1_800_000_000_000;
/** How many views one person may keep per list in these tests. */
const LIMIT = 2;
const STAFF: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const SYSTEM: ActorContext = systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null);
const VIEW: NewSavedListView = { listKey: "admin.users", name: "Banned", query: "status=banned", shared: true };

const ROW = {
	id: "v-1",
	userId: USER,
	listKey: "admin.users",
	name: "Banned",
	query: "status=banned",
	shared: true,
	createdAt: BigInt(NOW),
	createdBy: USER,
	updatedAt: BigInt(NOW),
	updatedBy: USER,
	isDeleted: false,
	deletedAt: null,
	deletedBy: null,
};

describe("PrismaSavedListViewStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaSavedListViewStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("lists the person's own views, and refuses an actor that is not a person", async () => {
		prisma.answer("savedListView.findMany", [ROW]);

		await expect(store.own(STAFF, "admin.users")).resolves.toMatchObject([{ id: "v-1", ownerName: null, createdAt: NOW }]);
		await expect(store.own(SYSTEM, "admin.users")).rejects.toThrow("Saved views belong to a signed-in person");
	});

	it("lists views other staff shared, naming each owner (or none for a vanished one)", async () => {
		prisma
			.answer("savedListView.findMany", [
				{ ...ROW, userId: OTHER },
				{ ...ROW, id: "v-2", userId: "33333333-3333-4333-8333-333333333333" },
			])
			.answer("user.findMany", [{ id: OTHER, fullName: "Ola" }]);

		await expect(store.sharedByOthers(STAFF, "admin.users")).resolves.toMatchObject([{ ownerName: "Ola" }, { ownerName: null }]);
	});

	it("saves a view unless its name is taken or the list is full", async () => {
		prisma.answer("savedListView.count", 1, 0, LIMIT, 0, 0).answer("savedListView.create", ROW);

		await expect(store.save(STAFF, VIEW, LIMIT)).resolves.toEqual({ kind: "name-taken" });
		await expect(store.save(STAFF, VIEW, LIMIT)).resolves.toEqual({ kind: "full" });
		await expect(store.save(STAFF, VIEW, LIMIT)).resolves.toMatchObject({ kind: "saved", view: { id: "v-1" } });
	});

	it("answers name-taken when a concurrent save won the unique name, and passes other failures on", async () => {
		prisma
			.answer("savedListView.count", 0)
			.rejectWith("savedListView.create", new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));
		await expect(store.save(STAFF, VIEW, LIMIT)).resolves.toEqual({ kind: "name-taken" });

		prisma.reset();
		prisma.answer("savedListView.count", 0).rejectWith("savedListView.create", new Prisma.PrismaClientKnownRequestError("timeout", { code: "P1008", clientVersion: "test" }));
		await expect(store.save(STAFF, VIEW, LIMIT)).rejects.toThrow("timeout");

		prisma.reset();
		prisma.answer("savedListView.count", 0).rejectWith("savedListView.create", new Error("db down"));
		await expect(store.save(STAFF, VIEW, LIMIT)).rejects.toThrow("db down");
	});

	it("removes only a live view of the person", async () => {
		prisma.answer("savedListView.updateMany", { count: 1 }, { count: 0 });

		await expect(store.remove(STAFF, "v-1", NOW)).resolves.toBe(true);
		await expect(store.remove(STAFF, "v-1", NOW)).resolves.toBe(false);
	});
});

describe("savedViewsEraser", () => {
	it("soft-deletes every view of the person, shared ones included", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("savedListView.updateMany", { count: 3 });

		await expect(savedViewsEraser(prisma.transactions()).erase({ userId: USER, email: "ann@acme.test", actor: SYSTEM })).resolves.toBe(3);
		expect(prisma.argsOf("savedListView.updateMany")).toEqual([{ where: { userId: USER, isDeleted: false }, data: { isDeleted: true } }]);
	});
});
