import { Prisma } from "@prisma/client";
import { epochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { ConcurrentModificationError } from "../../../../../platform/infrastructure/persistence/persistence.errors";
import { DeviceSession } from "../../../domain/aggregates/device-session.aggregate";
import { TwoFactorEnrollment, type TwoFactorEnrollmentState } from "../../../domain/aggregates/two-factor-enrollment.aggregate";
import { TwoFactorLoginChallenge } from "../../../domain/aggregates/two-factor-login-challenge.aggregate";
import {
	BackupCodeRejectedError,
	EmailAlreadyRegisteredError,
	EmailAlreadyVerifiedError,
	InvalidTwoFactorCodeError,
	MfaChallengeAlreadyUsedError,
} from "../../../domain/errors/identity.errors";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import { revokedBySystem, revokedByUser } from "../../../domain/value-objects/session-revoker.value-object";
import { TokenVersion } from "../../../domain/value-objects/token-version.value-object";
import { toUserAccount, type UserLogin } from "../identity-row.mappers";
import { PrismaDeviceSessionRepository } from "../prisma-device-session.repository";
import { PrismaTwoFactorEnrollmentRepository, PrismaTwoFactorLoginChallengeRepository } from "../prisma-two-factor.repository";
import { PrismaUserAccountRepository, USERS_EMAIL_UNIQUE_INDEX } from "../prisma-user-account.repository";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const EMAIL = EmailAddress.of("ann@acme.test");

const LOGIN_ROW: UserLogin = {
	id: USER,
	email: "ann@acme.test",
	fullName: "Ann",
	isActive: true,
	isSuperAdmin: false,
	isLoadTestUser: false,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
	isDeleted: false,
	deletedAt: null,
	emailVerifiedAt: null,
	tokenVersion: 3,
	twoFactorEnabled: false,
	mfaEnrollmentDeadline: null,
	mfaAssuredAt: null,
	passwordHash: "hash",
	failedLoginAttempts: 0,
	lockedUntil: null,
	bannedAt: null,
	bannedByUserId: null,
	banReason: null,
};

/** A unique violation of `index`, as the Postgres driver adapter reports it. */
function uniqueViolation(index: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { driverAdapterError: { cause: { constraint: { index } } } } });
}

describe("PrismaUserAccountRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaUserAccountRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds accounts by id, live email and under a row lock", async () => {
		prisma.answer("user.findUnique", LOGIN_ROW, null, LOGIN_ROW, null, LOGIN_ROW).answer("user.count", 1, 0);

		await expect(repository.findById(USER)).resolves.toMatchObject({ id: USER });
		await expect(repository.findByEmail(EMAIL)).resolves.toBeNull();
		await expect(repository.lockById(USER)).resolves.toMatchObject({ id: USER });
		await expect(repository.findById(USER)).resolves.toBeNull();
		await expect(repository.findByEmail(EMAIL)).resolves.toMatchObject({ id: USER });
		await expect(repository.existsByEmail(EMAIL)).resolves.toBe(true);
		await expect(repository.existsByEmail(EMAIL)).resolves.toBe(false);
		expect(prisma.sqlOf("$queryRaw")).toEqual(['SELECT id FROM "User" WHERE id = ? FOR UPDATE']);
	});

	it("adds an account, reporting a taken email and passing any other failure on", async () => {
		const account = toUserAccount(LOGIN_ROW);

		await repository.add(account);
		prisma.rejectWith("user.create", uniqueViolation(USERS_EMAIL_UNIQUE_INDEX));
		await expect(repository.add(account)).rejects.toBeInstanceOf(EmailAlreadyRegisteredError);
		prisma.reset();
		prisma.rejectWith("user.create", uniqueViolation("Other_key"));
		await expect(repository.add(account)).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
	});

	it("adds an account only while its email is free", async () => {
		prisma.answer("user.createMany", { count: 1 }, { count: 0 });

		await expect(repository.addIfEmailFree(toUserAccount(LOGIN_ROW))).resolves.toBe(true);
		await expect(repository.addIfEmailFree(toUserAccount(LOGIN_ROW))).resolves.toBe(false);
		expect(prisma.argsOf("user.createMany")).toMatchObject([{ skipDuplicates: true }, {}]);
	});

	it("writes each change of an account, refusing a lost compare-and-set", async () => {
		prisma.answer("user.updateMany", { count: 1 });
		const account = toUserAccount(LOGIN_ROW);
		account.changePassword("new-hash", false, NOW);
		account.verifyEmail(NOW);
		account.unlock(NOW);
		account.recordMfaAssurance(NOW);
		account.rename("Ann Lee", NOW);
		account.banBy(ADMIN, "abuse", NOW);
		account.unban(LATER);
		account.eraseAsTombstone("erased@acme.test", "unusable", LATER);

		await repository.save(account);

		expect(prisma.operations()).toEqual([
			"user.updateMany",
			"passwordHistory.create",
			"user.updateMany",
			"user.update",
			"user.update",
			"user.update",
			"user.updateMany",
			"user.updateMany",
			"user.updateMany",
		]);
		expect(prisma.argsOf("user.update")).toMatchObject([
			{ data: { failedLoginAttempts: 0 } },
			{ data: { mfaAssuredAt: NOW } },
			{ data: { fullName: "Ann Lee", profileVersion: { increment: 1 } } },
		]);
	});

	it("refuses each compare-and-set write that lost", async () => {
		prisma.answer("user.updateMany", { count: 0 });
		const changes: readonly ((account: ReturnType<typeof toUserAccount>) => void)[] = [
			(account): void => {
				account.changePassword("new-hash", false, NOW);
			},
			(account): void => {
				account.banBy(ADMIN, "abuse", NOW);
			},
			(account): void => {
				account.eraseAsTombstone("erased@acme.test", "unusable", NOW);
			},
		];

		for (const change of changes) {
			const account = toUserAccount(LOGIN_ROW);
			change(account);
			await expect(repository.save(account)).rejects.toBeInstanceOf(ConcurrentModificationError);
		}
		const verifying = toUserAccount(LOGIN_ROW);
		verifying.verifyEmail(NOW);
		await expect(repository.save(verifying)).rejects.toBeInstanceOf(EmailAlreadyVerifiedError);
		const banned = toUserAccount({ ...LOGIN_ROW, isActive: false, bannedAt: BigInt(NOW), banReason: "abuse", bannedByUserId: ADMIN });
		banned.unban(LATER);
		await expect(repository.save(banned)).rejects.toBeInstanceOf(ConcurrentModificationError);
	});

	it("counts a failed sign-in atomically, and nothing for a missing account", async () => {
		prisma.answer("$queryRaw", [{ failedAttempts: 5, lockedUntil: BigInt(LATER), locked_now: true }], [{ failedAttempts: 1, lockedUntil: null, locked_now: false }], []);

		await expect(repository.recordFailedSignIn(USER, NOW)).resolves.toMatchObject({ lockedNow: true });
		await expect(repository.recordFailedSignIn(USER, NOW)).resolves.toMatchObject({ lockedNow: false });
		await expect(repository.recordFailedSignIn(USER, NOW)).resolves.toBeNull();
	});

	it("resets the lockout, reads recent password hashes and bumps token versions", async () => {
		prisma.answer("passwordHistory.findMany", [{ passwordHash: "old" }]);

		await repository.resetLockout(USER, NOW);
		await expect(repository.recentPasswordHashes(USER, 5)).resolves.toEqual(["old"]);
		await repository.bumpTokenVersions([], NOW);
		await repository.bumpTokenVersions([USER], NOW);

		expect(prisma.argsOf("user.updateMany")).toMatchObject([
			{ data: { failedLoginAttempts: 0, lockedUntil: null } },
			{ where: { id: { in: [USER] } }, data: { tokenVersion: { increment: 1 } } },
		]);
	});

	it("serializes the super-admin bootstrap and reads the active super-admins", async () => {
		prisma.answer("user.count", 2).answer("user.findMany", [{ email: "root@acme.test" }]);

		await repository.lockSuperAdminBootstrap();
		await expect(repository.countActiveSuperAdmins("SuperAdmin")).resolves.toBe(2);
		await expect(repository.activeSuperAdminEmails()).resolves.toEqual([EmailAddress.of("root@acme.test")]);
		expect(prisma.sqlOf("$executeRaw").join("")).toContain("pg_advisory_xact_lock");
	});
});

const SECRET = { ciphertext: "c", iv: "i", keyVersion: 1 };
const ENROLLMENT: TwoFactorEnrollmentState = {
	userId: USER,
	enabled: false,
	secret: null,
	lastTotpStep: null,
	pendingSetup: { secret: SECRET, backupCodeHashes: ["h-1"], expiresAt: LATER },
	activeBackupCodes: [{ id: "code-1", codeHash: "h-0" }],
	tokenVersion: TokenVersion.of(3),
};

describe("PrismaTwoFactorEnrollmentRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaTwoFactorEnrollmentRepository(prisma.client);
	const userRow = {
		id: USER,
		twoFactorEnabled: true,
		twoFactorSecretCiphertext: "c",
		twoFactorSecretIv: "i",
		twoFactorSecretKeyVersion: 1,
		twoFactorLastTotpStep: BigInt(7),
		tokenVersion: 3,
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("loads the enrollment with its pending setup and live backup codes, or nothing for a missing account", async () => {
		prisma
			.answer("user.findUnique", userRow, { ...userRow, twoFactorEnabled: false, twoFactorSecretIv: null, twoFactorLastTotpStep: null }, null)
			.answer("twoFactorPendingSetup.findUnique", null, { secretCiphertext: "c", secretIv: "i", secretKeyVersion: 1, backupCodesHashes: ["h-1"], expiresAt: BigInt(LATER) })
			.answer("backupCode.findMany", [{ id: "code-1", codeHash: "h-0" }]);

		const enabled = await repository.findByUserId(USER);
		const pending = await repository.findByUserId(USER);

		expect(enabled?.enabledSecretForLogin()).toEqual(SECRET);
		expect(pending?.pendingSecretAt(NOW)).toEqual(SECRET);
		await expect(repository.findByUserId(USER)).resolves.toBeNull();
	});

	it("starts a setup, enables it and rotates it with a backup code, writing each change", async () => {
		prisma.answer("user.updateMany", { count: 1 }).answer("backupCode.updateMany", { count: 1 });
		const enrollment = TwoFactorEnrollment.rehydrate(ENROLLMENT);
		enrollment.startSetup(SECRET, ["h-2"], NOW);
		enrollment.enable({ valid: true, timeStep: 9 }, SECRET, NOW);
		enrollment.rotate(true, { kind: "backup_code", matchedCodeId: "code-1" }, { secret: SECRET, backupCodeHashes: ["h-3"] }, LATER);
		enrollment.acceptLoginCode({ valid: true, timeStep: 10 }, LATER);

		await repository.save(enrollment);

		expect(prisma.operations()).toEqual([
			"twoFactorPendingSetup.upsert",
			"user.updateMany",
			"backupCode.updateMany",
			"backupCode.createMany",
			"twoFactorPendingSetup.deleteMany",
			"backupCode.updateMany",
			"user.updateMany",
			"backupCode.updateMany",
			"twoFactorPendingSetup.deleteMany",
			"twoFactorPendingSetup.upsert",
			"user.updateMany",
		]);
		expect(prisma.argsOf("backupCode.createMany")).toEqual([{ data: [{ userId: USER, codeHash: "h-2" }] }]);
	});

	it("refuses each lost compare-and-set write", async () => {
		prisma.answer("user.updateMany", { count: 0 }).answer("backupCode.updateMany", { count: 0 });
		const enabling = TwoFactorEnrollment.rehydrate(ENROLLMENT);
		enabling.enable({ valid: true, timeStep: 9 }, SECRET, NOW);
		const enabled = TwoFactorEnrollment.rehydrate({ ...ENROLLMENT, enabled: true, secret: SECRET, pendingSetup: null });
		const clearing = TwoFactorEnrollment.rehydrate({ ...ENROLLMENT, enabled: true, secret: SECRET, pendingSetup: null });
		clearing.rotate(true, { kind: "totp", verification: { valid: true, timeStep: 9 } }, { secret: SECRET, backupCodeHashes: ["h-3"] }, NOW);
		enabled.consumeBackupCodeForLogin("code-1", NOW);
		const login = TwoFactorEnrollment.rehydrate({ ...ENROLLMENT, enabled: true, secret: SECRET, pendingSetup: null });
		login.acceptLoginCode({ valid: true, timeStep: 9 }, NOW);

		await expect(repository.save(enabling)).rejects.toBeInstanceOf(ConcurrentModificationError);
		await expect(repository.save(clearing)).rejects.toBeInstanceOf(ConcurrentModificationError);
		await expect(repository.save(enabled)).rejects.toBeInstanceOf(BackupCodeRejectedError);
		await expect(repository.save(login)).rejects.toBeInstanceOf(InvalidTwoFactorCodeError);
	});
});

describe("PrismaTwoFactorLoginChallengeRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaTwoFactorLoginChallengeRepository(prisma.client);
	const open = { id: "ch-1", userId: USER, purpose: "LOGIN", clientType: "WEB", deviceInfo: null, ipAddress: null };

	beforeEach(() => {
		prisma.reset();
	});

	it("finds, adds and consumes a challenge once", async () => {
		prisma
			.answer("twoFactorLoginChallenge.findUnique", { ...open, attemptCount: 0, maxAttempts: 5, consumedAt: null, expiresAt: BigInt(LATER) }, null)
			.answer("twoFactorLoginChallenge.updateMany", { count: 1 }, { count: 0 });
		const challenge = TwoFactorLoginChallenge.open({ ...open, purpose: "LOGIN" }, NOW);

		await expect(repository.findById("ch-1")).resolves.toMatchObject({ id: "ch-1" });
		await expect(repository.findById("ch-1")).resolves.toBeNull();
		await repository.add(challenge);
		await repository.saveConsumed(challenge);
		challenge.consume(NOW);
		await repository.saveConsumed(challenge);
		await expect(repository.saveConsumed(challenge)).rejects.toBeInstanceOf(MfaChallengeAlreadyUsedError);

		expect(prisma.argsOf("twoFactorLoginChallenge.create")).toMatchObject([{ data: { id: "ch-1", userId: USER, purpose: "LOGIN" } }]);
	});

	it("counts a failed attempt, or nothing once the challenge is spent", async () => {
		prisma.answer("$queryRaw", [{ attemptCount: 2 }], []);

		await expect(repository.recordFailedAttempt("ch-1", NOW)).resolves.toEqual({ attemptCount: 2 });
		await expect(repository.recordFailedAttempt("ch-1", NOW)).resolves.toBeNull();
	});
});

const SESSION_ROW = {
	id: "s-1",
	userId: USER,
	token: "hash-1",
	previousTokenHash: null,
	clientType: "WEB",
	browserName: "Firefox",
	browserVersion: null,
	osName: null,
	osVersion: null,
	deviceType: "desktop",
	deviceModel: null,
	deviceName: null,
	appVersion: null,
	signInMethod: "PASSWORD",
	ipAddress: "203.0.113.9",
	lastIpAddress: null,
	locationCountry: "MY",
	locationRegion: null,
	locationCity: null,
	createdAt: BigInt(NOW),
	lastActiveAt: BigInt(NOW),
	expiresAt: BigInt(LATER),
	isDeleted: false,
	updatedAt: BigInt(NOW),
};

describe("PrismaDeviceSessionRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaDeviceSessionRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a session, with or without a recorded device and place", async () => {
		prisma.answer("refreshToken.findUnique", SESSION_ROW, { ...SESSION_ROW, clientType: null, locationCountry: null }, { ...SESSION_ROW, deviceType: null }, null);

		await expect(repository.findById("s-1")).resolves.toMatchObject({ snapshot: { device: { clientType: "WEB" }, location: { country: "MY" } } });
		await expect(repository.findById("s-1")).resolves.toMatchObject({ snapshot: { device: null, location: null } });
		await expect(repository.findById("s-1")).resolves.toMatchObject({ snapshot: { device: null } });
		await expect(repository.findById("s-1")).resolves.toBeNull();
	});

	it("adds a session with its device and place, or without", async () => {
		prisma.answer("refreshToken.findUnique", SESSION_ROW, { ...SESSION_ROW, clientType: null, locationCountry: null });
		const located = await repository.findById("s-1");
		const bare = await repository.findById("s-1");

		for (const session of [located, bare]) {
			if (session !== null) {
				await repository.add(session);
			}
		}

		expect(prisma.argsOf("refreshToken.create")).toMatchObject([
			{ data: { clientType: "WEB", locationCountry: "MY" } },
			{ data: { clientType: null, deviceType: null, locationCountry: null, locationCity: null } },
		]);
	});

	it("saves a rotation compared-and-set on the presented token, re-reading the session when it lost", async () => {
		prisma.answer("refreshToken.updateMany", { count: 1 }, { count: 0 }).answer("refreshToken.findUnique", SESSION_ROW, null);
		const session = DeviceSession.rehydrate({ ...(await sessionState(prisma, repository)) });
		prisma.reset();
		prisma.answer("refreshToken.updateMany", { count: 1 }, { count: 0 }).answer("refreshToken.findUnique", SESSION_ROW, null);

		await expect(repository.saveRotation(session, "hash-1", NOW)).resolves.toEqual({ kind: "rotated" });
		session.rotate({ tokenHash: "hash-2", expiresAt: LATER, lastIpAddress: "198.51.100.1", rotatedAt: NOW });
		await expect(repository.saveRotation(session, "hash-1", NOW)).resolves.toEqual({ kind: "rotated" });
		await expect(repository.saveRotation(session, "hash-1", NOW)).resolves.toMatchObject({ kind: "lost", current: { id: "s-1" } });
		await expect(repository.saveRotation(session, "hash-1", NOW)).resolves.toEqual({ kind: "lost", current: null });
		const quiet = DeviceSession.rehydrate(session.snapshot);
		quiet.rotate({ tokenHash: "hash-3", expiresAt: LATER, lastIpAddress: null, rotatedAt: NOW });
		prisma.answer("refreshToken.updateMany", { count: 1 });
		await repository.saveRotation(quiet, "hash-2", NOW);

		expect(prisma.argsOf("refreshToken.updateMany")).toMatchObject([{ data: { lastIpAddress: "198.51.100.1" } }, {}, {}, { data: { token: "hash-3" } }]);
	});

	it("lists live sessions and revokes them by id, by user and one's own", async () => {
		prisma
			.answer("refreshToken.findMany", [{ id: "s-1", createdAt: BigInt(NOW), expiresAt: BigInt(LATER) }])
			.answer("refreshToken.updateMany", { count: 1 }, { count: 1 }, { count: 1 }, { count: 1 }, { count: 0 }, { count: 0 })
			.answer("refreshToken.findFirst", { id: "s-1" }, null);

		await expect(repository.liveSessionsOf(USER)).resolves.toEqual([{ id: "s-1", createdAt: NOW, expiresAt: LATER }]);
		await repository.revokeSessions([], revokedByUser(USER), NOW);
		await repository.revokeSessions(["s-1"], revokedByUser(USER), NOW);
		await repository.revokeAllOf([], revokedBySystem("system:logout-all"), NOW, null);
		await repository.revokeAllOf([USER], revokedBySystem("system:logout-all"), NOW, null);
		await repository.revokeAllOf([USER], revokedByUser(USER), NOW, "s-1");
		await expect(repository.revokeOwn("s-1", USER, revokedByUser(USER), NOW)).resolves.toBe("revoked");
		await expect(repository.revokeOwn("s-1", USER, revokedByUser(USER), NOW)).resolves.toBe("already_revoked");
		await expect(repository.revokeOwn("s-1", USER, revokedByUser(USER), NOW)).resolves.toBe("not_found");

		expect(prisma.argsOf("refreshToken.updateMany")).toMatchObject([
			{ where: { id: { in: ["s-1"] } }, data: { deletedBy: USER } },
			{ where: { userId: { in: [USER] } }, data: { deletedBy: "system:logout-all" } },
			{ where: { userId: { in: [USER] }, id: { not: "s-1" } } },
			{},
			{},
			{},
		]);
	});
});

/** A session state read through the repository's own mapper. */
async function sessionState(prisma: RecordingPrisma, repository: PrismaDeviceSessionRepository): Promise<DeviceSession["snapshot"]> {
	const session = await repository.findById("s-1");
	if (session === null) {
		throw new Error("the session fixture did not load");
	}
	prisma.reset();
	return session.snapshot;
}
