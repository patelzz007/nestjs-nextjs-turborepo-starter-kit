import { Prisma } from "@prisma/client";
import { FlagGroupMemberListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { NewFlagGroup } from "../../../application/ports/flag-group.store";
import { PrismaFlagGroupStore } from "../prisma-flag-group.store";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const GROUP = "33333333-3333-4333-8333-333333333333";
const STORE = "44444444-4444-4444-8444-444444444444";
const TENANT = "55555555-5555-4555-8555-555555555555";
const RULE = "66666666-6666-4666-8666-666666666666";
const NOW = 1_800_000_000_000;
/** A catalogue version a change raised it to. */
const VERSION = 4;
/** The most members a listed group may hold in these tests. */
const MAX_MEMBERS = 3;
const ADMIN: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const IN_BETA = { attribute: "FLAG_GROUP", operator: "IN_GROUP", groupKey: "beta" };
const LIST_ROW = {
	id: GROUP,
	key: "beta",
	name: "Beta",
	description: "Early users",
	kind: "LIST",
	unit: "USER",
	conditions: null,
	updatedAt: BigInt(NOW),
	updatedBy: USER,
	_count: { members: 2 },
};
const CONDITIONS_ROW = { ...LIST_ROW, id: OTHER, key: "staff", kind: "CONDITIONS", unit: null, conditions: [{ attribute: "PLATFORM_STAFF", is: true }], updatedBy: null };
const REVISIONS = [
	{ kind: "FLAG", key: "till-redemption", content: { kind: "FLAG", rules: [{ id: RULE, name: "Beta", conditions: [IN_BETA], rollout: { kind: "FIXED", percentage: 100 } }] } },
	{ kind: "FLAG", key: "till-redemption", content: { kind: "FLAG", rules: [{ id: RULE, name: "Beta", conditions: [IN_BETA], rollout: { kind: "FIXED", percentage: 50 } }] } },
	{
		kind: "CONFIG",
		key: "reward-claim-cta",
		content: {
			kind: "CONFIG",
			values: [{ name: "bold", value: { emphasis: "bold" } }],
			rules: [{ id: RULE, name: "Beta", conditions: [IN_BETA], rollout: { kind: "FIXED", percentage: 100 }, valueName: "bold" }],
		},
	},
	{ kind: "FLAG", key: "retired-flag", content: { kind: "FLAG", rules: [] } },
];
const NEW_LIST: NewFlagGroup = { key: "beta", name: "Beta", description: "Early users", definition: { kind: "LIST", unit: "USER" }, reason: "Group the beta users" };

function uniqueViolationOn(index: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
		code: "P2002",
		clientVersion: "test",
		meta: { driverAdapterError: { cause: { constraint: { index } } } },
	});
}

describe("PrismaFlagGroupStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaFlagGroupStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("lists groups with the live and pending revisions that name them, once each", async () => {
		prisma
			.answer("flagGroup.findMany", [LIST_ROW, CONDITIONS_ROW])
			.answer("flagRevision.findMany", REVISIONS)
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }]);

		await expect(store.list(ADMIN)).resolves.toMatchObject([
			{
				key: "beta",
				definition: { kind: "LIST", unit: "USER" },
				memberCount: 2,
				usedBy: [
					{ kind: "FLAG", key: "till-redemption" },
					{ kind: "CONFIG", key: "reward-claim-cta" },
				],
				updatedByName: "Ann Lee",
			},
			{ key: "staff", definition: { kind: "CONDITIONS" }, usedBy: [], updatedByName: null },
		]);
	});

	it("finds a group, or none", async () => {
		prisma
			.answer("flagGroup.findFirst", { ...LIST_ROW, updatedBy: OTHER }, null)
			.answer("flagRevision.findMany", [])
			.answer("user.findMany", []);

		await expect(store.find(ADMIN, GROUP)).resolves.toMatchObject({ id: GROUP, updatedByName: null });
		await expect(store.find(ADMIN, GROUP)).resolves.toBeNull();
	});

	it("creates a listed or a condition group once per key", async () => {
		prisma
			.answer("flagGroup.count", 0, 0, 1)
			.answer("flagGroup.create", { id: GROUP })
			.answer("flagGroup.findUniqueOrThrow", LIST_ROW)
			.answer("flagRevision.findMany", [])
			.answer("user.findMany", [])
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.create(ADMIN, NEW_LIST)).resolves.toMatchObject({ value: { id: GROUP }, version: VERSION });
		await store.create(ADMIN, { ...NEW_LIST, key: "staff", definition: { kind: "CONDITIONS", conditions: [{ attribute: "PLATFORM_STAFF", is: true }] } });
		await expect(store.create(ADMIN, NEW_LIST)).resolves.toBeNull();
		expect(prisma.argsOf("flagGroup.create")).toMatchObject([
			{ data: { kind: "LIST", unit: "USER" } },
			{ data: { kind: "CONDITIONS", conditions: [{ attribute: "PLATFORM_STAFF" }] } },
		]);
	});

	it("answers a key another admin took at the same moment as taken, and rethrows anything else", async () => {
		prisma.answer("flagGroup.count", 0).rejectWith("flagGroup.create", uniqueViolationOn("FlagGroup_key_key"));

		await expect(store.create(ADMIN, NEW_LIST)).resolves.toBeNull();
		prisma.rejectWith("flagGroup.create", new Error("connection lost"));
		await expect(store.create(ADMIN, NEW_LIST)).rejects.toThrow("connection lost");
	});

	it("updates a live group, keeping a listed group's definition, or finds none", async () => {
		prisma
			.answer("flagGroup.updateMany", { count: 1 }, { count: 1 }, { count: 0 })
			.answer("flagGroup.findUniqueOrThrow", LIST_ROW)
			.answer("flagRevision.findMany", [])
			.answer("user.findMany", [])
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION });
		const change = { name: "Beta", description: "Early users", reason: "Rename the beta group" };

		await expect(store.update(ADMIN, GROUP, { ...change, conditions: null })).resolves.toMatchObject({ version: VERSION });
		await store.update(ADMIN, GROUP, { ...change, conditions: [{ attribute: "PLATFORM_STAFF", is: true }] });
		await expect(store.update(ADMIN, GROUP, { ...change, conditions: null })).resolves.toBeNull();
		const [keptDefinition, newConditions] = prisma.argsOf("flagGroup.updateMany");
		expect(keptDefinition).toMatchObject({ data: { name: "Beta" } });
		expect(keptDefinition).not.toHaveProperty("data.conditions");
		expect(newConditions).toMatchObject({ data: { conditions: [{ attribute: "PLATFORM_STAFF" }] } });
	});

	it("removes a live group with its members, or finds none", async () => {
		prisma.answer("flagGroup.updateMany", { count: 1 }, { count: 0 }).answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.remove(ADMIN, GROUP, NOW)).resolves.toStrictEqual({ value: true, version: VERSION });
		await expect(store.remove(ADMIN, GROUP, NOW)).resolves.toBeNull();
		expect(prisma.argsOf("flagGroupMember.updateMany")).toStrictEqual([{ where: { groupId: GROUP, isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(NOW) } }]);
	});

	it("refuses member changes to a missing group or one that is not a listed group", async () => {
		prisma.answer("flagGroup.findFirst", null, { kind: "CONDITIONS", unit: null }, { kind: "LIST", unit: null });

		await expect(store.changeMembers(ADMIN, GROUP, "ADD", [USER], MAX_MEMBERS, NOW)).resolves.toStrictEqual({ kind: "NOT_FOUND" });
		await expect(store.changeMembers(ADMIN, GROUP, "ADD", [USER], MAX_MEMBERS, NOW)).resolves.toStrictEqual({ kind: "NOT_LISTED" });
		await expect(store.changeMembers(ADMIN, GROUP, "ADD", [USER], MAX_MEMBERS, NOW)).resolves.toStrictEqual({ kind: "NOT_LISTED" });
	});

	it("adds only people, merchants and stores that exist, never past the limit, and devices unchecked", async () => {
		prisma
			.answer(
				"flagGroup.findFirst",
				{ kind: "LIST", unit: "USER" },
				{ kind: "LIST", unit: "USER" },
				{ kind: "LIST", unit: "TENANT" },
				{ kind: "LIST", unit: "LOCATION" },
				{ kind: "LIST", unit: "DEVICE" },
			)
			.answer("user.findMany", [{ id: USER }], [{ id: USER }, { id: OTHER }])
			.answer("tenant.findMany", [{ id: TENANT }])
			.answer("location.findMany", [{ id: STORE }])
			.answer("flagGroupMember.findMany", [{ subjectId: USER }], [], [], [])
			.answer("flagGroupMember.count", MAX_MEMBERS, 1, 2, 1, 2, 1, 2)
			.answer("flagGroupMember.createMany", { count: 1 }, { count: 1 }, { count: 0 })
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.changeMembers(ADMIN, GROUP, "ADD", [USER, OTHER], MAX_MEMBERS, NOW)).resolves.toStrictEqual({
			kind: "UNKNOWN_SUBJECTS",
			unit: "USER",
			subjectIds: [OTHER],
		});
		await expect(store.changeMembers(ADMIN, GROUP, "ADD", [USER, OTHER, OTHER], MAX_MEMBERS, NOW)).resolves.toStrictEqual({ kind: "TOO_MANY", limit: MAX_MEMBERS });
		await expect(store.changeMembers(ADMIN, GROUP, "ADD", [TENANT], MAX_MEMBERS, NOW)).resolves.toStrictEqual({
			kind: "CHANGED",
			written: { value: { changed: 1, memberCount: 2 }, version: VERSION },
		});
		await store.changeMembers(ADMIN, GROUP, "ADD", [STORE], MAX_MEMBERS, NOW);
		await expect(store.changeMembers(ADMIN, GROUP, "ADD", ["device-1"], MAX_MEMBERS, NOW)).resolves.toMatchObject({
			kind: "CHANGED",
			written: { value: { changed: 0 }, version: null },
		});
	});

	it("removes members, raising the version only when someone left", async () => {
		prisma
			.answer("flagGroup.findFirst", { kind: "LIST", unit: "USER" })
			.answer("flagGroupMember.updateMany", { count: 1 }, { count: 0 })
			.answer("flagGroupMember.count", 1)
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.changeMembers(ADMIN, GROUP, "REMOVE", [USER], MAX_MEMBERS, NOW)).resolves.toMatchObject({ written: { value: { changed: 1 }, version: VERSION } });
		await expect(store.changeMembers(ADMIN, GROUP, "REMOVE", [USER], MAX_MEMBERS, NOW)).resolves.toMatchObject({ written: { value: { changed: 0 }, version: null } });
	});

	it("pages a group's members with their names and who added them, for every unit", async () => {
		const members = [
			{ subjectId: USER, createdAt: BigInt(NOW), createdBy: USER },
			{ subjectId: OTHER, createdAt: BigInt(NOW), createdBy: null },
			{ subjectId: STORE, createdAt: BigInt(NOW), createdBy: OTHER },
		];
		prisma
			.answer("flagGroup.findFirst", null, { unit: "USER" }, { unit: "TENANT" }, { unit: "LOCATION" }, { unit: "DEVICE" }, { unit: null })
			.answer("flagGroupMember.count", members.length)
			.answer("flagGroupMember.findMany", members)
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }])
			.answer("tenant.findMany", [{ id: OTHER, displayName: "Kopi" }])
			.answer("location.findMany", [{ id: STORE, name: "Store A" }]);
		const query = FlagGroupMemberListQuerySchema.parse({ page: "2", limit: "3" });

		await expect(store.members(ADMIN, GROUP, query)).resolves.toBeNull();
		await expect(store.members(ADMIN, GROUP, query)).resolves.toMatchObject({
			total: 3,
			items: [
				{ subjectId: USER, name: "Ann Lee", addedAt: NOW, addedByName: "Ann Lee" },
				{ subjectId: OTHER, name: null, addedByName: null },
				{ subjectId: STORE, name: null, addedByName: null },
			],
		});
		await expect(store.members(ADMIN, GROUP, query)).resolves.toMatchObject({ items: [{ name: null }, { name: "Kopi" }, { name: null }] });
		await expect(store.members(ADMIN, GROUP, query)).resolves.toMatchObject({ items: [{ name: null }, { name: null }, { name: "Store A" }] });
		await expect(store.members(ADMIN, GROUP, query)).resolves.toMatchObject({ items: [{ name: null }, { name: null }, { name: null }] });
		await expect(store.members(ADMIN, GROUP, query)).resolves.toMatchObject({ total: 3 });
		const [firstPage] = prisma.argsOf("flagGroupMember.findMany");
		expect(firstPage).toMatchObject({ skip: 3, take: 3 });
	});
});
