import { adminMfaRecoveryListQuery, adminUserListQuery, epochMs, sessionListQuery } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { createTestPublicUrls } from "../../../../../../e2e/support/public-urls";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { CorruptAggregateStateError } from "../../../../../platform/domain/errors/corrupt-aggregate-state.error";
import { PrismaIdentityReadRepository } from "../prisma-identity.read-repository";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const FILE = "44444444-4444-4444-8444-444444444444";
/** The profile reads after the first, each with an avatar that is not live. */
const DEAD_AVATAR_READS = 5;
const REQUEST = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };
const ACTOR: ActorContext = {
	kind: "user",
	userId: ADMIN,
	sessionId: "s-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: REQUEST,
};

const ACCOUNT_ROW = {
	id: USER,
	email: "ann@acme.test",
	fullName: "Ann",
	isActive: true,
	isSuperAdmin: false,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
	isDeleted: false,
	deletedAt: null,
	emailVerifiedAt: BigInt(NOW),
	tokenVersion: 3,
	twoFactorEnabled: true,
	failedLoginAttempts: 0,
	lockedUntil: null,
};
const ADMIN_ROW = { ...ACCOUNT_ROW, bannedAt: null, bannedByUserId: null, banReason: null, bannedBy: null };

describe("PrismaIdentityReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaIdentityReadRepository(prisma.transactions(), createTestPublicUrls());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads an account by id and by email, and nothing for a missing one", async () => {
		prisma.answer("user.findUnique", ACCOUNT_ROW, null, { ...ACCOUNT_ROW, emailVerifiedAt: null, deletedAt: BigInt(NOW) }, null);

		await expect(repository.findAccount(ACTOR, USER)).resolves.toMatchObject({ id: USER, emailVerifiedAt: NOW, tokenVersion: 3 });
		await expect(repository.findAccount(ACTOR, USER)).resolves.toBeNull();
		await expect(repository.findAccountByEmail(ACTOR, "ann@acme.test")).resolves.toMatchObject({ emailVerifiedAt: null, deletedAt: NOW });
		await expect(repository.findAccountByEmail(ACTOR, "ann@acme.test")).resolves.toBeNull();
		expect(prisma.argsOf("user.findUnique")).toMatchObject([{ where: { id: USER } }, {}, { where: { email: "ann@acme.test", isDeleted: false } }, {}]);
	});

	it("lists admin accounts with every filter, continuing after a cursor", async () => {
		prisma.answer("user.count", 2).answer("user.findMany", [ADMIN_ROW]);
		const first = await repository.listAdminAccounts(ACTOR, adminUserListQuery.schema.parse({ limit: 1 }));
		prisma.reset();
		prisma
			.answer("user.count", 1)
			.answer("user.findMany", [{ ...ADMIN_ROW, bannedAt: BigInt(NOW), banReason: "abuse", bannedByUserId: ADMIN, bannedBy: { id: ADMIN, fullName: "Admin" } }]);

		const next = await repository.listAdminAccounts(
			ACTOR,
			adminUserListQuery.schema.parse({
				limit: 1,
				cursor: first.nextCursor,
				search: "ann",
				filter: { status: { eq: "banned" }, role: { eq: "Admin" }, referrerId: { eq: ADMIN }, referralStatus: { eq: "redeemed" } },
			}),
		);

		expect(first.items).toMatchObject([{ id: USER, ban: null, failedLoginAttempts: 0, lockedUntil: null }]);
		expect(next.items).toMatchObject([{ ban: { bannedAt: NOW, reason: "abuse", bannedBy: { id: ADMIN, fullName: "Admin" } } }]);
		expect(prisma.argsOf("user.findMany")).toMatchObject([
			{
				where: {
					AND: [
						{
							AND: [
								{ OR: [{ fullName: { contains: "ann" } }, { email: { contains: "ann" } }] },
								{ bannedAt: { not: null } },
								{ userRoles: { some: { role: { name: "Admin" } } } },
								{ signupReferralsAsReferee: { referrerUserId: ADMIN } },
								{ signupReferralsAsReferee: { successfulAt: { not: null } } },
							],
						},
						{ OR: [{}, {}] },
					],
				},
			},
		]);
	});

	it("filters admin accounts by each derived status and by an unredeemed referral", async () => {
		for (const status of ["active", "inactive", "locked"]) {
			await repository.listAdminAccounts(ACTOR, adminUserListQuery.schema.parse({ filter: { status: { eq: status } } }));
		}
		await repository.listAdminAccounts(ACTOR, adminUserListQuery.schema.parse({ filter: { referralStatus: { eq: "not_redeemed" } } }));

		expect(prisma.argsOf("user.count")).toMatchObject([
			{ where: { AND: [{ isActive: true, OR: [{ lockedUntil: null }, {}] }] } },
			{ where: { AND: [{ isActive: false, bannedAt: null }] } },
			{ where: { AND: [{ lockedUntil: {} }] } },
			{ where: { AND: [{ signupReferralsAsReferee: { successfulAt: null } }] } },
		]);
	});

	it("reads one admin account, refusing a half-written ban", async () => {
		prisma.answer("user.findUnique", ADMIN_ROW, null, { ...ADMIN_ROW, bannedAt: BigInt(NOW) }, { ...ADMIN_ROW, banReason: "abuse" });

		await expect(repository.findAdminAccount(ACTOR, USER)).resolves.toMatchObject({ id: USER, ban: null });
		await expect(repository.findAdminAccount(ACTOR, USER)).resolves.toBeNull();
		await expect(repository.findAdminAccount(ACTOR, USER)).rejects.toBeInstanceOf(CorruptAggregateStateError);
		await expect(repository.findAdminAccount(ACTOR, USER)).rejects.toBeInstanceOf(CorruptAggregateStateError);
	});

	it("reads the own profile with a live avatar only", async () => {
		const avatar = { fileId: FILE, isDeleted: false, updatedAt: BigInt(NOW), file: { status: "READY", isDeleted: false, publicPath: "https://cdn.test/a.png", variants: [] } };
		const profile = { id: USER, email: "ann@acme.test", fullName: "Ann", locale: "en", profileVersion: 2, createdAt: BigInt(NOW), updatedAt: BigInt(NOW) };
		prisma.answer(
			"user.findFirst",
			{ ...profile, avatar },
			{ ...profile, avatar: { ...avatar, isDeleted: true } },
			{ ...profile, avatar: { ...avatar, file: { ...avatar.file, isDeleted: true } } },
			{ ...profile, avatar: { ...avatar, file: { ...avatar.file, status: "PENDING" } } },
			{ ...profile, avatar: { ...avatar, file: { ...avatar.file, publicPath: null } } },
			{ ...profile, avatar: null },
			null,
		);

		await expect(repository.findOwnProfile(ACTOR, USER)).resolves.toMatchObject({ avatar: { fileId: FILE, url: "https://cdn.test/a.png", updatedAt: NOW }, version: 2 });
		for (let read = 0; read < DEAD_AVATAR_READS; read += 1) {
			await expect(repository.findOwnProfile(ACTOR, USER)).resolves.toMatchObject({ avatar: null });
		}
		await expect(repository.findOwnProfile(ACTOR, USER)).resolves.toBeNull();
	});

	it("lists the own preferences, dropping unknown keys and values a key does not accept", async () => {
		prisma.answer("userPreference.findMany", [
			{ key: "board.planning.groupBy", value: "epic", version: 1 },
			{ key: "board.planning.groupBy", value: "story", version: 1 },
			{ key: "board.execution.showSubtasks", value: { nested: true }, version: 1 },
			{ key: "unknown", value: true, version: 1 },
		]);

		await expect(repository.listOwnPreferences(ACTOR, USER)).resolves.toEqual({ preferences: [{ key: "board.planning.groupBy", value: "epic", version: 1 }] });
	});

	it("lists the active sessions, marking the current one and placing a located one", async () => {
		const session = {
			id: "s-1",
			clientType: "WEB",
			browserName: "Firefox",
			browserVersion: "130",
			osName: "macOS",
			osVersion: "15",
			deviceType: "desktop",
			deviceModel: null,
			deviceName: null,
			appVersion: null,
			signInMethod: "PASSWORD",
			ipAddress: "203.0.113.9",
			lastIpAddress: null,
			locationCountry: "MY",
			locationRegion: null,
			locationCity: "Kuala Lumpur",
			createdAt: BigInt(NOW),
			lastActiveAt: BigInt(NOW),
			expiresAt: BigInt(LATER),
		};
		prisma.answer("refreshToken.count", 2).answer("refreshToken.findMany", [session]);
		const first = await repository.listActiveSessions(ACTOR, USER, "s-1", sessionListQuery.schema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("refreshToken.count", 1).answer("refreshToken.findMany", [{ ...session, id: "s-2", locationCountry: null }]);

		const next = await repository.listActiveSessions(ACTOR, USER, "s-1", sessionListQuery.schema.parse({ limit: 1, cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: "s-1", isCurrent: true, location: { country: "MY", region: null, city: "Kuala Lumpur" } }]);
		expect(next.items).toMatchObject([{ id: "s-2", isCurrent: false, location: null }]);
	});

	it("lists passkeys and reads the backup codes", async () => {
		prisma
			.answer("webAuthnCredential.findMany", [
				{ id: "pk-1", name: "Laptop", deviceType: "multiDevice", backedUp: true, transports: ["internal"], createdAt: BigInt(NOW), lastUsedAt: null },
				{ id: "pk-2", name: "Key", deviceType: "singleDevice", backedUp: false, transports: ["usb"], createdAt: BigInt(NOW), lastUsedAt: BigInt(LATER) },
			])
			.answer("backupCode.count", 4)
			.answer("backupCode.findMany", [{ codeHash: "h-1" }]);

		await expect(repository.listPasskeys(ACTOR, USER)).resolves.toMatchObject([
			{ id: "pk-1", lastUsedAt: null },
			{ id: "pk-2", lastUsedAt: LATER },
		]);
		await expect(repository.countUnusedBackupCodes(ACTOR, USER)).resolves.toBe(4);
		await expect(repository.unusedBackupCodeHashes(ACTOR, USER)).resolves.toEqual(["h-1"]);
	});

	it("reads the latest MFA recovery request", async () => {
		prisma.answer("mfaRecoveryRequest.findFirst", { status: "APPROVED", scheduledUnlockAt: BigInt(LATER) }, null);

		await expect(repository.latestMfaRecovery(ACTOR, USER)).resolves.toMatchObject({ status: "APPROVED" });
		await expect(repository.latestMfaRecovery(ACTOR, USER)).resolves.toBeNull();
	});

	it("lists MFA recovery requests with the status and user filters, continuing after a cursor", async () => {
		const row = {
			id: "r-1",
			userId: USER,
			user: { email: "ann@acme.test", fullName: "Ann" },
			status: "PENDING",
			requestedAt: BigInt(NOW),
			reviewedBy: null,
			reviewedAt: null,
			scheduledUnlockAt: null,
			completedAt: null,
			notes: null,
		};
		prisma.answer("mfaRecoveryRequest.count", 2).answer("mfaRecoveryRequest.findMany", [row]);
		const first = await repository.listMfaRecoveries(ACTOR, adminMfaRecoveryListQuery.schema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("mfaRecoveryRequest.count", 1).answer("mfaRecoveryRequest.findMany", [{ ...row, id: "r-0", reviewedAt: BigInt(NOW), completedAt: BigInt(LATER) }]);

		const next = await repository.listMfaRecoveries(
			ACTOR,
			adminMfaRecoveryListQuery.schema.parse({ limit: 1, cursor: first.nextCursor, filter: { status: { eq: "PENDING" }, userId: { eq: USER } } }),
		);

		expect(first.items).toEqual([
			{
				id: "r-1",
				userId: USER,
				userEmail: "ann@acme.test",
				userFullName: "Ann",
				status: "PENDING",
				requestedAt: NOW,
				reviewedBy: null,
				reviewedAt: null,
				scheduledUnlockAt: null,
				completedAt: null,
				notes: null,
			},
		]);
		expect(next.items).toMatchObject([{ id: "r-0", reviewedAt: NOW, completedAt: LATER }]);
	});

	it("orders each list by the requested columns, the id breaking ties", async () => {
		await repository.listAdminAccounts(ACTOR, adminUserListQuery.schema.parse({ sort: "fullName,-email" }));
		await repository.listMfaRecoveries(ACTOR, adminMfaRecoveryListQuery.schema.parse({ sort: "createdAt" }));
		await repository.listActiveSessions(ACTOR, USER, null, sessionListQuery.schema.parse({ sort: "-createdAt" }));

		expect(prisma.argsOf("user.findMany")).toMatchObject([{ orderBy: [{ fullName: "asc" }, { email: "desc" }, { id: "desc" }] }]);
		expect(prisma.argsOf("mfaRecoveryRequest.findMany")).toMatchObject([{ orderBy: [{ createdAt: "asc" }, { id: "asc" }] }]);
		expect(prisma.argsOf("refreshToken.findMany")).toMatchObject([{ orderBy: [{ createdAt: "desc" }, { id: "desc" }] }]);
	});

	it("finds a usable password-reset token by its digest", async () => {
		prisma.answer("passwordResetToken.findFirst", { userId: USER, token: "hash" }, null);

		await expect(repository.findUsableResetTokenHash(ACTOR, "digest", NOW)).resolves.toEqual({ userId: USER, tokenHash: "hash" });
		await expect(repository.findUsableResetTokenHash(ACTOR, "digest", NOW)).resolves.toBeNull();
	});
});
