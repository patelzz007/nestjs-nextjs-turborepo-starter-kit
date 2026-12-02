import { Prisma } from "@prisma/client";
import type { FlagRevisionContent } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { NewRevision } from "../../../application/ports/flag-admin.store";
import { PrismaFlagAdminStore } from "../prisma-flag-admin.store";

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const STORE = "33333333-3333-4333-8333-333333333333";
const TENANT = "44444444-4444-4444-8444-444444444444";
const RULE = "55555555-5555-4555-8555-555555555555";
const NOW = 1_800_000_000_000;
const LATER = 1_800_000_060_000;
/** A catalogue version a write raised it to. */
const VERSION = 9;
const KEY = "till-redemption";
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
const CONTENT: FlagRevisionContent = { kind: "FLAG", rules: [{ id: RULE, name: "Everyone", conditions: [], rollout: { kind: "FIXED", percentage: 100 } }] };
const LIVE_ROW = {
	id: "rev-1",
	key: KEY,
	number: 1,
	status: "LIVE",
	content: CONTENT,
	reason: "First rollout of the till",
	source: "CONSOLE",
	promotedFrom: null,
	authorUserId: USER,
	createdAt: BigInt(NOW),
	decidedAt: BigInt(NOW),
	decidedByUserId: OTHER,
	decisionReason: null,
	expiresAt: null,
};
const PENDING_ROW = {
	...LIVE_ROW,
	id: "rev-2",
	number: 2,
	status: "PENDING",
	promotedFrom: "staging",
	authorUserId: null,
	decidedAt: null,
	decidedByUserId: null,
	expiresAt: BigInt(LATER),
};
const OVERRIDE_BASE = {
	key: KEY,
	isOn: true,
	reason: "Pilot",
	updatedAt: BigInt(NOW),
	updatedBy: USER,
	user: null,
	location: null,
	tenant: null,
	userId: null,
	locationId: null,
	tenantId: null,
};
const NEW_REVISION: NewRevision = {
	kind: "FLAG",
	key: KEY,
	content: CONTENT,
	reason: "Open the till to everyone",
	source: "CONSOLE",
	promotedFrom: null,
	basedOn: 1,
	pendingUntil: null,
	at: NOW,
};

function uniqueViolationOn(index: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
		code: "P2002",
		clientVersion: "test",
		meta: { driverAdapterError: { cause: { constraint: { index } } } },
	});
}

describe("PrismaFlagAdminStore reads", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaFlagAdminStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("gathers each key's live and pending revision, naming their authors and deciders when known", async () => {
		prisma.answer("flagRevision.findMany", [LIVE_ROW, PENDING_ROW, { ...LIVE_ROW, key: "customer-tiers" }]).answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }]);

		const heads = await store.heads(ADMIN, "FLAG");

		expect(heads.get(KEY)).toMatchObject({
			live: { number: 1, authorName: "Ann Lee", decidedByName: null },
			pending: { number: 2, promotedFrom: "staging", authorName: null },
		});
		expect(heads.get("customer-tiers")).toMatchObject({ pending: null });
	});

	it("lists a key's revisions, newest first", async () => {
		prisma.answer("flagRevision.findMany", [PENDING_ROW, LIVE_ROW]).answer("user.findMany", []);

		await expect(store.revisions(ADMIN, "FLAG", KEY)).resolves.toMatchObject([
			{ number: 2, expiresAt: LATER },
			{ number: 1, decidedAt: NOW, expiresAt: null },
		]);
	});

	it("reads the kill switches, skipping keys the code no longer declares", async () => {
		prisma
			.answer("featureFlagKillSwitch.findMany", [
				{ key: KEY, isOn: true, reason: "Incident", updatedAt: BigInt(NOW), updatedBy: USER },
				{ key: "customer-tiers", isOn: false, reason: "Back", updatedAt: BigInt(NOW), updatedBy: OTHER },
				{ key: "showcase", isOn: false, reason: "Seeded", updatedAt: BigInt(NOW), updatedBy: null },
				{ key: "retired-flag", isOn: true, reason: "Old", updatedAt: BigInt(NOW), updatedBy: null },
			])
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }]);

		const switches = await store.killSwitches(ADMIN);

		expect([...switches.keys()]).toStrictEqual([KEY, "customer-tiers", "showcase"]);
		expect(switches.get("showcase")).toMatchObject({ changedByName: null });
		expect(switches.get(KEY)).toMatchObject({ on: true, changedByName: "Ann Lee" });
		expect(switches.get("customer-tiers")).toMatchObject({ changedByName: null });
	});

	it("reads overrides of every unit, naming their subjects when they still exist, and skips unreadable rows", async () => {
		prisma
			.answer("featureFlagOverride.findMany", [
				{ ...OVERRIDE_BASE, id: "o-1", unit: "USER", userId: USER, user: { fullName: "Ann Lee" } },
				{ ...OVERRIDE_BASE, id: "o-2", unit: "USER", userId: OTHER, updatedBy: null },
				{ ...OVERRIDE_BASE, id: "o-3", unit: "LOCATION", locationId: STORE, location: { name: "Store A", tenant: { displayName: "Kopi" } } },
				{ ...OVERRIDE_BASE, id: "o-4", unit: "LOCATION", locationId: STORE },
				{ ...OVERRIDE_BASE, id: "o-5", unit: "TENANT", tenantId: TENANT, tenant: { displayName: "Kopi" } },
				{ ...OVERRIDE_BASE, id: "o-6", unit: "TENANT", tenantId: TENANT, updatedBy: OTHER },
				{ ...OVERRIDE_BASE, id: "o-7", unit: "TENANT" },
				{ ...OVERRIDE_BASE, id: "o-8", key: "retired-flag", unit: "USER", userId: USER },
			])
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }]);

		const overrides = await store.overrides(ADMIN, null);
		await store.overrides(ADMIN, KEY);

		expect(overrides).toMatchObject([
			{ id: "o-1", subjectName: "Ann Lee", tenantName: null, updatedByName: "Ann Lee" },
			{ id: "o-2", subjectName: null, updatedByName: null },
			{ id: "o-3", subjectName: "Store A", tenantName: "Kopi" },
			{ id: "o-4", subjectName: null, tenantName: null },
			{ id: "o-5", subjectName: "Kopi" },
			{ id: "o-6", subjectName: null },
		]);
		expect(prisma.argsOf("featureFlagOverride.findMany")).toMatchObject([{ where: { isDeleted: false } }, { where: { isDeleted: false, key: KEY } }]);
	});

	it("reads the live group keys", async () => {
		prisma.answer("flagGroup.findMany", [{ key: "beta" }]);

		await expect(store.groupKeys(ADMIN)).resolves.toStrictEqual(new Set(["beta"]));
	});

	it("totals each key's recent exposures and its latest one, from the raw rows or the daily sums", async () => {
		prisma
			.answer(
				"featureFlagExposure.groupBy",
				[
					{ key: KEY, _count: { _all: 3 } },
					{ key: "customer-tiers", _count: { _all: 1 } },
				],
				[
					{ key: KEY, _max: { occurredAt: BigInt(NOW) } },
					{ key: "customer-tiers", _max: { occurredAt: null } },
				],
			)
			.answer("featureFlagExposureDaily.groupBy", [
				{ key: KEY, _max: { day: BigInt(NOW - 1) } },
				{ key: "reward-claim-cta", _max: { day: BigInt(1) } },
			]);

		await expect(store.exposureTotals(ADMIN, "FLAG", NOW)).resolves.toStrictEqual(
			new Map([
				[KEY, { count: 3, lastAt: NOW }],
				["reward-claim-cta", { count: 0, lastAt: 1 }],
				["customer-tiers", { count: 1, lastAt: null }],
			]),
		);
	});

	it("counts a key's decision paths over the last day and week, with its latest exposure or none", async () => {
		const path = { source: "RULE", ruleId: RULE, value: "on", exposures: "4", subjects: "2" };
		prisma.answer("$queryRaw", [path]).answer("featureFlagExposure.aggregate", { _max: { occurredAt: BigInt(NOW) } }, { _max: { occurredAt: null } });

		await expect(store.exposureStats(ADMIN, "FLAG", KEY, LATER)).resolves.toMatchObject({ last24h: [{ exposures: 4, subjects: 2 }], lastExposureAt: NOW });
		await expect(store.exposureStats(ADMIN, "FLAG", KEY, LATER)).resolves.toMatchObject({ lastExposureAt: null });
	});

	it("searches people, merchants and stores an override can name, with or without a search term", async () => {
		prisma
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee", email: "ann@acme.test" }])
			.answer("tenant.findMany", [{ id: TENANT, displayName: "Kopi" }])
			.answer("location.findMany", [{ id: STORE, name: "Store A", tenant: { displayName: "Kopi" } }]);

		await expect(store.searchSubjects(ADMIN, "USER", "", 5)).resolves.toStrictEqual([{ id: USER, name: "Ann Lee", detail: "ann@acme.test" }]);
		await store.searchSubjects(ADMIN, "USER", "ann", 5);
		await expect(store.searchSubjects(ADMIN, "TENANT", "", 5)).resolves.toStrictEqual([{ id: TENANT, name: "Kopi", detail: null }]);
		await store.searchSubjects(ADMIN, "TENANT", "ko", 5);
		await expect(store.searchSubjects(ADMIN, "LOCATION", "", 5)).resolves.toStrictEqual([{ id: STORE, name: "Store A", detail: "Kopi" }]);
		await store.searchSubjects(ADMIN, "LOCATION", "st", 5);

		expect(prisma.argsOf("user.findMany")).toMatchObject([
			{ where: { isDeleted: false } },
			{ where: { OR: [{ fullName: { contains: "ann" } }, { email: { contains: "ann" } }] } },
		]);
		expect(prisma.argsOf("tenant.findMany")).toMatchObject([{}, { where: { displayName: { contains: "ko" } } }]);
		expect(prisma.argsOf("location.findMany")).toMatchObject([{}, { where: { OR: [{ name: { contains: "st" } }, { tenant: { displayName: { contains: "st" } } }] } }]);
	});
});

describe("PrismaFlagAdminStore revision writes", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaFlagAdminStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("refuses a new revision while one is pending, or when it was based on a revision no longer live", async () => {
		prisma.answer(
			"flagRevision.findMany",
			[
				{ number: 1, status: "LIVE" },
				{ number: 2, status: "PENDING" },
			],
			[{ number: 3, status: "LIVE" }],
		);

		await expect(store.writeRevision(ADMIN, NEW_REVISION)).resolves.toStrictEqual({ kind: "PENDING_EXISTS", pending: 2 });
		await expect(store.writeRevision(ADMIN, NEW_REVISION)).resolves.toStrictEqual({ kind: "CONFLICT", live: 3 });
	});

	it("puts a revision live over the current one, raising the version", async () => {
		prisma
			.answer("flagRevision.findMany", [{ number: 1, status: "LIVE" }])
			.answer("flagRevision.aggregate", { _max: { number: 1 } })
			.answer("flagRevision.create", { ...LIVE_ROW, number: 2 })
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION })
			.answer("user.findMany", []);

		await expect(store.writeRevision(ADMIN, NEW_REVISION)).resolves.toMatchObject({ kind: "WRITTEN", written: { value: { number: 2 }, version: VERSION } });
		expect(prisma.argsOf("flagRevision.updateMany")).toStrictEqual([{ where: { kind: "FLAG", key: KEY, status: "LIVE" }, data: { status: "SUPERSEDED" } }]);
		expect(prisma.argsOf("flagRevision.create")).toMatchObject([{ data: { number: 2, status: "LIVE", decidedAt: BigInt(NOW), decidedByUserId: USER, expiresAt: null } }]);
	});

	it("files a flag's first revision as pending a second person, leaving the version alone", async () => {
		prisma
			.answer("flagRevision.findMany", [])
			.answer("flagRevision.aggregate", { _max: { number: null } })
			.answer("flagRevision.create", PENDING_ROW)
			.answer("user.findMany", []);

		await expect(store.writeRevision(ADMIN, { ...NEW_REVISION, basedOn: null, pendingUntil: LATER })).resolves.toMatchObject({ kind: "WRITTEN", written: { version: null } });
		expect(prisma.callsTo("flagRevision.updateMany")).toHaveLength(0);
		expect(prisma.argsOf("flagRevision.create")).toMatchObject([{ data: { number: 1, status: "PENDING", decidedAt: null, decidedByUserId: null, expiresAt: BigInt(LATER) } }]);
	});

	it("answers a concurrent save of the same flag as a conflict, and rethrows anything else", async () => {
		prisma
			.answer("flagRevision.findMany", [{ number: 1, status: "LIVE" }])
			.answer("flagRevision.aggregate", { _max: { number: 1 } })
			.rejectWith("flagRevision.create", uniqueViolationOn("FlagRevision_kind_key_live_key"));

		await expect(store.writeRevision(ADMIN, NEW_REVISION)).resolves.toStrictEqual({ kind: "CONFLICT", live: null });
		prisma.rejectWith("flagRevision.create", new Error("connection lost"));
		await expect(store.writeRevision(ADMIN, NEW_REVISION)).rejects.toThrow("connection lost");
	});

	it("decides a pending revision: missing, already decided, expired, one's own, approved or rejected", async () => {
		const decision = { kind: "FLAG", key: KEY, number: 2, approve: true, reason: "Looks right to me", at: NOW } satisfies Parameters<
			PrismaFlagAdminStore["decideRevision"]
		>[1];
		prisma
			.answer(
				"flagRevision.findFirst",
				null,
				LIVE_ROW,
				{ ...PENDING_ROW, expiresAt: BigInt(NOW) },
				{ ...PENDING_ROW, authorUserId: USER },
				{ ...PENDING_ROW, authorUserId: OTHER, expiresAt: null },
				PENDING_ROW,
			)
			.answer(
				"flagRevision.update",
				{ ...PENDING_ROW, status: "EXPIRED" },
				{ ...PENDING_ROW, status: "LIVE", decidedByUserId: USER },
				{ ...PENDING_ROW, status: "REJECTED", decidedByUserId: USER },
			)
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION })
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }]);

		await expect(store.decideRevision(ADMIN, decision)).resolves.toStrictEqual({ kind: "NOT_FOUND" });
		await expect(store.decideRevision(ADMIN, decision)).resolves.toStrictEqual({ kind: "NOT_PENDING" });
		await expect(store.decideRevision(ADMIN, decision)).resolves.toStrictEqual({ kind: "NOT_PENDING" });
		await expect(store.decideRevision(ADMIN, decision)).resolves.toStrictEqual({ kind: "SELF" });
		await expect(store.decideRevision(ADMIN, decision)).resolves.toMatchObject({
			kind: "DECIDED",
			written: { value: { status: "LIVE", decidedByName: "Ann Lee" }, version: VERSION },
		});
		await expect(store.decideRevision(ADMIN, { ...decision, approve: false })).resolves.toMatchObject({
			kind: "DECIDED",
			written: { value: { status: "REJECTED" }, version: null },
		});
		expect(prisma.argsOf("flagRevision.updateMany")).toHaveLength(1);
	});
});

describe("PrismaFlagAdminStore kill switches and overrides", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaFlagAdminStore(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("throws a kill switch the first time, and flips the same row after", async () => {
		prisma
			.answer("featureFlagKillSwitch.findFirst", null, { id: "ks-1" })
			.answer("featureFlagKillSwitch.create", { isOn: true, reason: "Incident", updatedAt: BigInt(NOW), updatedBy: USER })
			.answer(
				"featureFlagKillSwitch.update",
				{ isOn: false, reason: "Fixed", updatedAt: BigInt(LATER), updatedBy: null },
				{ isOn: true, reason: "Again", updatedAt: BigInt(LATER), updatedBy: OTHER },
			)
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION })
			.answer("user.findMany", [{ id: USER, fullName: "Ann Lee" }]);

		await expect(store.setKillSwitch(ADMIN, KEY, true, "Incident")).resolves.toStrictEqual({
			value: { on: true, reason: "Incident", changedAt: NOW, changedByName: "Ann Lee" },
			version: VERSION,
		});
		await expect(store.setKillSwitch(ADMIN, KEY, false, "Fixed")).resolves.toMatchObject({ value: { on: false, changedByName: null } });
		await expect(store.setKillSwitch(ADMIN, KEY, true, "Again")).resolves.toMatchObject({ value: { changedByName: null } });
	});

	it("sets an override for a person, a store or a merchant that exists, replacing the live one", async () => {
		prisma
			.answer("user.count", 1, 0)
			.answer("location.count", 1)
			.answer("tenant.count", 1)
			.answer("featureFlagOverride.create", { ...OVERRIDE_BASE, id: "o-1", unit: "USER", userId: USER, updatedBy: null })
			.answer("featureFlagCatalogVersion.upsert", { version: VERSION })
			.answer("user.findMany", []);
		const change = { on: true, reason: "Pilot", at: NOW };

		await expect(store.setOverride(ADMIN, KEY, { ...change, unit: "USER", subjectId: USER })).resolves.toMatchObject({ value: { subjectId: USER }, version: VERSION });
		await expect(store.setOverride(ADMIN, KEY, { ...change, unit: "USER", subjectId: OTHER })).resolves.toBeNull();
		await store.setOverride(ADMIN, KEY, { ...change, unit: "LOCATION", subjectId: STORE });
		await store.setOverride(ADMIN, KEY, { ...change, unit: "TENANT", subjectId: TENANT });

		expect(prisma.argsOf("featureFlagOverride.updateMany")).toMatchObject([
			{ where: { unit: "USER", userId: USER, locationId: null, tenantId: null } },
			{ where: { unit: "LOCATION", userId: null, locationId: STORE, tenantId: null } },
			{ where: { unit: "TENANT", userId: null, locationId: null, tenantId: TENANT } },
		]);
	});

	it("removes a live override, or finds none to remove", async () => {
		prisma.answer("featureFlagOverride.updateMany", { count: 1 }, { count: 0 }).answer("featureFlagCatalogVersion.upsert", { version: VERSION });

		await expect(store.removeOverride(ADMIN, KEY, "o-1", NOW)).resolves.toStrictEqual({ value: true, version: VERSION });
		await expect(store.removeOverride(ADMIN, KEY, "o-1", NOW)).resolves.toBeNull();
	});
});
