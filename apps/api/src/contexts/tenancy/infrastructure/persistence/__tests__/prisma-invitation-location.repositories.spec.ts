import { Prisma } from "@prisma/client";
import { epochMs } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { Invitation, type InvitationState } from "../../../domain/aggregates/invitation.aggregate";
import { Location } from "../../../domain/aggregates/location.aggregate";
import {
	InviteNoLongerPendingError,
	InvitePendingError,
	LocationStatusConflictError,
	MerchantInviteUnavailableError,
	OnboardingDocumentsClosedError,
} from "../../../domain/errors/tenants.errors";
import { LocationScope } from "../../../domain/value-objects/location-scope.value-object";
import { allocateUniqueLocationCode, slugifyLocationName } from "../location-code";
import { PrismaInvitationRepository } from "../prisma-invitation.repository";
import { PrismaLocationRepository } from "../prisma-location.repository";
import { isUniqueConstraintViolation, withUniqueViolationAs } from "../unique-violation";

const NOW = epochMs(1_800_000_000_000);
const DAY = 86_400_000;
const TENANT = "33333333-3333-4333-8333-333333333333";
const STORE = "44444444-4444-4444-8444-444444444444";
const USER = "11111111-1111-4111-8111-111111111111";

function uniqueViolation(): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
}

function invitationRow(overrides: object = {}): object {
	return {
		id: "inv-1",
		tenantId: TENANT,
		email: "ann@example.com",
		kind: "TEAM_MEMBER",
		status: "PENDING",
		intendedRole: "CASHIER",
		locationScopeType: "SELECTED",
		locationScopes: [{ locationId: STORE }],
		expiresAt: BigInt(NOW + DAY),
		acceptedByUserId: null,
		acceptedAt: null,
		documentsSubmittedAt: null,
		...overrides,
	};
}

function loaded(overrides: Partial<InvitationState> = {}): Invitation {
	return Invitation.rehydrate({
		id: "inv-1",
		tenantId: TENANT,
		email: "ann@example.com",
		kind: "TEAM_MEMBER",
		status: "PENDING",
		intendedRole: "CASHIER",
		locationScopeType: "ALL_LOCATIONS",
		locationIds: [],
		expiresAt: epochMs(NOW + DAY),
		acceptedByUserId: null,
		acceptedAt: null,
		documentsSubmittedAt: null,
		...overrides,
	});
}

describe("unique violations", () => {
	it("turns a unique-constraint violation into the conflict, and lets anything else through", async () => {
		await expect(
			withUniqueViolationAs(
				() => Promise.reject(uniqueViolation()),
				() => new InvitePendingError(),
			),
		).rejects.toBeInstanceOf(InvitePendingError);
		await expect(
			withUniqueViolationAs(
				() => Promise.reject(new Error("down")),
				() => new InvitePendingError(),
			),
		).rejects.toThrow("down");
		await expect(
			withUniqueViolationAs(
				() => Promise.resolve(1),
				() => new InvitePendingError(),
			),
		).resolves.toBe(1);
		expect(isUniqueConstraintViolation(new Error("x"))).toBe(false);
		expect(isUniqueConstraintViolation(new Prisma.PrismaClientKnownRequestError("fk", { code: "P2003", clientVersion: "test" }))).toBe(false);
	});
});

describe("PrismaInvitationRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaInvitationRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds pending and accepted invitations by token, id and email", async () => {
		prisma.answer("tenantInvitation.findFirst", invitationRow({ acceptedAt: BigInt(NOW), documentsSubmittedAt: BigInt(NOW) }), invitationRow(), null);

		await expect(repository.findPendingTeamInviteByTokenHash("hash")).resolves.toMatchObject({ id: "inv-1", email: "ann@example.com" });
		await expect(repository.findPendingTeamInvite(TENANT, "inv-1")).resolves.toMatchObject({ acceptedByUserId: null });
		await repository.findPendingTeamInviteByEmail(TENANT, "ann@example.com");
		await repository.findPendingOnboardingInviteByTokenHash("hash");
		await expect(repository.findAcceptedOnboardingInviteByTokenHash("hash")).resolves.toBeNull();

		expect(prisma.argsOf("tenantInvitation.findFirst")).toEqual([
			{ where: { tokenHash: "hash", kind: "TEAM_MEMBER", status: "PENDING" }, include: { locationScopes: { select: { locationId: true } } } },
			{ where: { id: "inv-1", tenantId: TENANT, kind: "TEAM_MEMBER", status: "PENDING" }, include: { locationScopes: { select: { locationId: true } } } },
			{ where: { tenantId: TENANT, email: "ann@example.com", kind: "TEAM_MEMBER", status: "PENDING" }, include: { locationScopes: { select: { locationId: true } } } },
			{ where: { tokenHash: "hash", kind: "PLATFORM_ONBOARDING", status: "PENDING" }, include: { locationScopes: { select: { locationId: true } } } },
			{ where: { tokenHash: "hash", kind: "PLATFORM_ONBOARDING", status: "ACCEPTED" }, include: { locationScopes: { select: { locationId: true } } } },
		]);
		expect(repository.nextId()).not.toBe(repository.nextId());
	});

	it("adds a new team invite with its selected stores, and an onboarding invite for every store", async () => {
		const team = Invitation.issueTeamInvite(
			"inv-1",
			TENANT,
			"ann@example.com",
			"CASHIER",
			LocationScope.selected([STORE]),
			{ inviteeIsMember: false, activeLocationCount: 1 },
			"hash",
			USER,
			NOW,
		);
		const onboarding = Invitation.issueOnboardingInvite("inv-2", TENANT, "owner@example.com", "OWNER", "hash-2", USER, NOW);

		await repository.add(team);
		await repository.add(onboarding);

		expect(prisma.argsOf("tenantInvitation.create")).toMatchObject([
			{
				data: {
					id: "inv-1",
					tenantId: TENANT,
					tokenHash: "hash",
					status: "PENDING",
					createdByAdminId: USER,
					locationScopes: { create: [{ tenantId: TENANT, locationId: STORE }] },
				},
			},
			{ data: { id: "inv-2", kind: "PLATFORM_ONBOARDING", locationScopeType: "ALL_LOCATIONS" } },
		]);
		expect(prisma.argsOf("tenantInvitation.create")).not.toMatchObject([{}, { data: { locationScopes: {} } }]);
	});

	it("refuses to add an invitation that is not new, and reports a concurrent duplicate as pending", async () => {
		await expect(repository.add(loaded())).rejects.toThrow("Invitation inv-1 is not a new invitation");
		prisma.rejectWith("tenantInvitation.create", uniqueViolation());

		await expect(repository.add(Invitation.issueOnboardingInvite("inv-2", TENANT, "owner@example.com", "OWNER", "hash", USER, NOW))).rejects.toBeInstanceOf(
			InvitePendingError,
		);
	});

	it("saves nothing without a change, or for a new invitation", async () => {
		await repository.save(loaded());
		await repository.save(Invitation.issueOnboardingInvite("inv-2", TENANT, "owner@example.com", "OWNER", "hash", USER, NOW));

		expect(prisma.operations()).toEqual([]);
	});

	it("accepts, revokes and expires an invitation by compare-and-set on its status", async () => {
		prisma.answer("tenantInvitation.updateMany", { count: 1 });
		const team = loaded();
		team.accept(USER, NOW);
		const onboarding = loaded({ kind: "PLATFORM_ONBOARDING" });
		onboarding.accept(USER, NOW);
		const revoked = loaded();
		revoked.revoke(NOW);
		const expired = loaded({ expiresAt: epochMs(NOW - 1) });
		expired.expire(NOW);

		for (const invitation of [team, onboarding, revoked, expired]) {
			await repository.save(invitation);
		}

		expect(prisma.argsOf("tenantInvitation.updateMany")).toEqual([
			{
				where: { id: "inv-1", kind: "TEAM_MEMBER", status: "PENDING", expiresAt: { gt: BigInt(NOW) }, tenant: { is: { isDeleted: false } } },
				data: { status: "ACCEPTED", acceptedByUserId: USER, acceptedAt: BigInt(NOW), updatedAt: BigInt(NOW) },
			},
			{
				where: { id: "inv-1", kind: "PLATFORM_ONBOARDING", status: "PENDING", expiresAt: { gt: BigInt(NOW) } },
				data: { status: "ACCEPTED", acceptedByUserId: USER, acceptedAt: BigInt(NOW), updatedAt: BigInt(NOW) },
			},
			{ where: { id: "inv-1", kind: "TEAM_MEMBER", tenantId: TENANT, status: "PENDING" }, data: { status: "REVOKED", updatedAt: BigInt(NOW) } },
			{ where: { id: "inv-1", kind: "TEAM_MEMBER", status: "PENDING", expiresAt: { lte: BigInt(NOW) } }, data: { status: "EXPIRED", updatedAt: BigInt(NOW) } },
		]);
	});

	it("records onboarding documents once, inside the window", async () => {
		prisma.answer("tenantInvitation.updateMany", { count: 1 });
		const onboarding = loaded({ kind: "PLATFORM_ONBOARDING", status: "ACCEPTED", acceptedByUserId: USER, acceptedAt: NOW });
		onboarding.consumeDocumentsWindow(NOW);

		await repository.save(onboarding);

		expect(prisma.argsOf("tenantInvitation.updateMany")).toMatchObject([
			{ where: { status: "ACCEPTED", documentsSubmittedAt: null }, data: { documentsSubmittedAt: BigInt(NOW) } },
		]);
	});

	it("reports a lost race with the error the kind of change calls for", async () => {
		const team = loaded();
		team.accept(USER, NOW);
		const onboarding = loaded({ kind: "PLATFORM_ONBOARDING" });
		onboarding.accept(USER, NOW);
		const documents = loaded({ kind: "PLATFORM_ONBOARDING", status: "ACCEPTED", acceptedByUserId: USER, acceptedAt: NOW });
		documents.consumeDocumentsWindow(NOW);

		await expect(repository.save(team)).rejects.toBeInstanceOf(InviteNoLongerPendingError);
		await expect(repository.save(onboarding)).rejects.toBeInstanceOf(MerchantInviteUnavailableError);
		await expect(repository.save(documents)).rejects.toBeInstanceOf(OnboardingDocumentsClosedError);
	});
});

describe("location codes", () => {
	it("slugs a store name, falling back to a fixed word for a name with no letters or digits", () => {
		expect(slugifyLocationName("  Kopi Corner — Bangsar!  ")).toBe("kopi-corner-bangsar");
		expect(slugifyLocationName("☕☕")).toBe("store");
	});

	it("takes the first code no live store uses, and gives up after a hundred", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("location.findFirst", { id: "taken" }, { id: "taken" }, null);

		await expect(allocateUniqueLocationCode(prisma.client, TENANT, "Kopi")).resolves.toBe("kopi-3");
		prisma.reset();
		prisma.answer("location.findFirst", { id: "taken" });
		await expect(allocateUniqueLocationCode(prisma.client, TENANT, "Kopi")).rejects.toThrow('Unable to allocate location code for "Kopi"');
		expect(prisma.callsTo("location.findFirst")).toHaveLength(100);
	});
});

describe("PrismaLocationRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaLocationRepository(prisma.client);
	const row = {
		id: STORE,
		tenantId: TENANT,
		name: "Kopi",
		code: "kopi",
		addressText: "1 Jalan",
		city: null,
		contactPhone: null,
		status: "ACTIVE",
		rejectionReason: null,
		isPrimary: false,
		requestedByUserId: USER,
		reviewedByUserId: USER,
		reviewedAt: BigInt(NOW),
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
	};

	beforeEach(() => {
		prisma.reset();
		vi.useFakeTimers({ now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("locks the tenant's location writes and counts and names its stores", async () => {
		prisma.answer("location.count", 2).answer("location.findMany", [{ name: "A" }, { name: "B" }]);

		await repository.lockTenant(TENANT);
		await expect(repository.countPending(TENANT)).resolves.toBe(2);
		await expect(repository.countActiveAmong(TENANT, [])).resolves.toBe(0);
		await expect(repository.countActiveAmong(TENANT, [STORE])).resolves.toBe(2);
		await expect(repository.activeNamesAmong(TENANT, [STORE])).resolves.toEqual(["A", "B"]);

		expect(prisma.firstCall("$executeRaw").slice(1)).toEqual([`tenant-locations:${TENANT}`]);
		expect(prisma.argsOf("location.count")).toEqual([
			{ where: { tenantId: TENANT, isDeleted: false, status: "PENDING_APPROVAL" } },
			{ where: { tenantId: TENANT, isDeleted: false, status: "ACTIVE", id: { in: [STORE] } } },
		]);
		expect(repository.nextId()).toHaveLength(36);
	});

	it("loads a live store and the live primary", async () => {
		prisma.answer("location.findFirst", row, null, { ...row, isPrimary: true, reviewedAt: null }, null);

		await expect(repository.findLive(TENANT, STORE)).resolves.toMatchObject({ id: STORE });
		await expect(repository.findLive(TENANT, STORE)).resolves.toBeNull();
		await expect(repository.findLivePrimary(TENANT)).resolves.toMatchObject({ isPrimary: true });
		await expect(repository.findLivePrimary(TENANT)).resolves.toBeNull();
	});

	it("adds a store under the tenant lock with a free code", async () => {
		prisma.answer("location.create", { ...row, status: "PENDING_APPROVAL", reviewedAt: null });

		const persisted = await repository.add(Location.requested(STORE, TENANT, { name: "Kopi", addressText: "1 Jalan", contactPhone: null }, null, USER, NOW));

		expect(persisted).toMatchObject({ id: STORE, code: "kopi", reviewedAt: null });
		expect(prisma.operations()).toEqual(["$executeRaw", "location.findFirst", "location.create"]);
		expect(prisma.argsOf("location.create")).toMatchObject([{ data: { code: "kopi", status: "PENDING_APPROVAL", reviewedAt: null, createdAt: BigInt(NOW) } }]);
	});

	it("adds a store reviewed at once with its review time", async () => {
		prisma.answer("location.create", row);
		const approved = Location.rehydrate({ ...row, reviewedAt: NOW, status: "ACTIVE" });

		await repository.add(approved);

		expect(prisma.argsOf("location.create")).toMatchObject([{ data: { reviewedAt: BigInt(NOW) } }]);
	});

	it("saves a change by compare-and-set on the loaded status and reads the row back", async () => {
		prisma.answer("location.updateMany", { count: 1 }).answer("location.findFirstOrThrow", row);
		const pending = Location.rehydrate({ ...row, status: "PENDING_APPROVAL", reviewedAt: null, reviewedByUserId: null });
		pending.review(true, null, USER, NOW);

		await expect(repository.save(pending)).resolves.toMatchObject({ id: STORE });
		expect(prisma.argsOf("location.updateMany")).toMatchObject([
			{ where: { id: STORE, tenantId: TENANT, isDeleted: false, status: "PENDING_APPROVAL" }, data: { status: "ACTIVE", reviewedAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
		]);
	});

	it("closes a store as a soft delete, never the primary one", async () => {
		prisma.answer("location.updateMany", { count: 1 }).answer("location.findFirstOrThrow", row);
		const open = Location.rehydrate({ ...row, reviewedAt: null });
		open.close("moved", USER, NOW);

		await repository.save(open);

		expect(prisma.argsOf("location.updateMany")).toMatchObject([
			{ where: { isPrimary: false, status: "ACTIVE" }, data: { closureReason: "moved", isDeleted: true, deletedAt: NOW, deletedBy: USER, updatedAt: NOW, reviewedAt: null } },
		]);
	});

	it("refuses to save a store never persisted, and reports a lost race", async () => {
		await expect(repository.save(Location.requested(STORE, TENANT, { name: "Kopi", addressText: "1 Jalan", contactPhone: null }, null, USER, NOW))).rejects.toThrow(
			`Location ${STORE} was never persisted`,
		);
		await expect(repository.save(Location.rehydrate({ ...row, reviewedAt: NOW }))).rejects.toBeInstanceOf(LocationStatusConflictError);
	});

	it("soft-deletes the member scopes of a closed store", async () => {
		prisma.answer("membershipLocationScope.updateMany", { count: 3 });

		await expect(repository.removeMemberScopes(Location.rehydrate({ ...row, reviewedAt: NOW }), USER, NOW)).resolves.toBe(3);
		expect(prisma.argsOf("membershipLocationScope.updateMany")).toEqual([
			{ where: { locationId: STORE, scopeType: "SELECTED", isDeleted: false }, data: { isDeleted: true, deletedAt: NOW, deletedBy: USER, updatedAt: NOW } },
		]);
	});
});
