import { Prisma } from "@prisma/client";
import { epochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { buildProviders } from "../../../../../../e2e/support/module-providers";
import { createTestPublicUrls } from "../../../../../../e2e/support/public-urls";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { TypedConfigService } from "../../../../../config/typed-config.service";
import { InTransactionEventRegistry, TransactionalEventCollector } from "@kit/core";
import { MagicLink } from "@kit/magic-link";
import { AuditTrailService } from "../../../../../platform/infrastructure/audit/audit-trail.service";
import { ConcurrentModificationError } from "@kit/database";
import { FileCategoryAccessRegistry } from "../../../../files/public-api";
import { NotificationsTransactionalPortsFactory } from "../../../../notifications/public-api";
import { ImpersonationSession, type ImpersonationParty } from "../../../domain/aggregates/impersonation-session.aggregate";
import { MfaRecoveryRequest } from "../../../domain/aggregates/mfa-recovery-request.aggregate";
import { Passkey } from "../../../domain/aggregates/passkey.aggregate";
import { UserProfile } from "../../../domain/aggregates/user-profile.aggregate";
import { WebAuthnChallenge } from "../../../domain/aggregates/web-authn-challenge.aggregate";
import { PasswordResetToken } from "../../../domain/entities/password-reset-token.entity";
import {
	ImpersonationSessionInvalidError,
	MfaRecoveryNotPendingError,
	PasskeyAlreadyRegisteredError,
	PasskeyChallengeInvalidError,
	PasskeyNotFoundError,
	PasskeyVerificationFailedError,
	PasswordResetTokenInvalidError,
	ProfileNotFoundError,
} from "../../../domain/errors/identity.errors";
import { BACKGROUND_AUDIT_ORIGIN, type AuditOrigin } from "../../../domain/value-objects/audit-origin.value-object";
import { createIdentityTransactionalPorts } from "../identity-transactional-ports";
import { IdentityFileRegistrations } from "../identity-file-registrations";
import { IdentityScopeFactory } from "../identity-scope.factory";
import { PrismaAuthorizationChangeFeedReadRepository } from "../prisma-authorization-change-feed.read-repository";
import { PrismaImpersonationSessionRepository } from "../prisma-impersonation-session.repository";
import { PrismaMfaRecoveryRequestRepository } from "../prisma-mfa-recovery-request.repository";
import { PrismaPasskeyRepository, PrismaWebAuthnChallengeRepository } from "../prisma-passkey.repository";
import { PrismaMagicLinkRepository } from "../prisma-magic-link.repository";
import { PrismaPasswordResetTokenRepository } from "../prisma-password-reset-token.repository";
import { UserAvatarFileScopeFactory } from "../prisma-user-avatar-bindings";
import { PrismaUserPreferenceRepository } from "../prisma-user-preference.repository";
import { PrismaUserProfileRepository } from "../prisma-user-profile.repository";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const ORIGIN: AuditOrigin = { correlationId: "corr-1", ipAddress: "198.51.100.7", userAgent: "Firefox", impersonatorId: null };
/** The batch size the retention jobs read with. */
const RETENTION_MS = 60_000;

function uniqueViolation(index: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { driverAdapterError: { cause: { constraint: { index } } } } });
}

const PASSKEY_ROW = {
	id: "pk-1",
	userId: USER,
	credentialId: "cred-1",
	publicKey: new Uint8Array([1, 2]),
	counter: BigInt(3),
	transports: ["usb"],
	deviceType: "SINGLE_DEVICE",
	backedUp: false,
	aaguid: "aaguid",
	name: "Key",
	createdAt: BigInt(NOW),
	lastUsedAt: null,
};

describe("PrismaPasskeyRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaPasskeyRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("lists, counts and finds live passkeys", async () => {
		prisma
			.answer("webAuthnCredential.findMany", [PASSKEY_ROW, { ...PASSKEY_ROW, id: "pk-2", lastUsedAt: BigInt(LATER) }])
			.answer("webAuthnCredential.count", 2)
			.answer("webAuthnCredential.findFirst", PASSKEY_ROW, null, PASSKEY_ROW, null);

		await expect(repository.listLive(USER)).resolves.toHaveLength(2);
		await expect(repository.countLive(USER)).resolves.toBe(2);
		await expect(repository.findLiveById("pk-1")).resolves.toMatchObject({ id: "pk-1" });
		await expect(repository.findLiveById("pk-1")).resolves.toBeNull();
		await expect(repository.findLiveByCredentialId("cred-1")).resolves.toMatchObject({ id: "pk-1" });
		await expect(repository.findLiveByCredentialId("cred-1")).resolves.toBeNull();
	});

	it("adds a passkey, reporting a credential already registered and passing other failures on", async () => {
		prisma.answer("webAuthnCredential.findFirst", PASSKEY_ROW);
		const passkey = await repository.findLiveById("pk-1");
		if (passkey === null) {
			throw new Error("the passkey fixture did not load");
		}

		await repository.add(passkey);
		prisma.rejectWith("webAuthnCredential.create", uniqueViolation("WebAuthnCredential_credentialId_key"));
		await expect(repository.add(passkey)).rejects.toBeInstanceOf(PasskeyAlreadyRegisteredError);
		prisma.reset();
		prisma.rejectWith("webAuthnCredential.create", new Error("db down"));
		await expect(repository.add(passkey)).rejects.toThrow("db down");
	});

	it("renames, records a use of and removes a passkey, refusing each lost write", async () => {
		prisma
			.answer("webAuthnCredential.findFirst", PASSKEY_ROW)
			.answer("webAuthnCredential.updateMany", { count: 1 }, { count: 1 }, { count: 1 }, { count: 0 }, { count: 0 }, { count: 0 });
		const load = async (): Promise<Passkey> => {
			const passkey = await repository.findLiveById("pk-1");
			if (passkey === null) {
				throw new Error("the passkey fixture did not load");
			}
			return passkey;
		};
		const kept = await load();
		kept.rename("Desk key", NOW);
		kept.recordUse({ newCounter: 4, backedUp: true }, NOW);
		kept.remove(USER, NOW);
		const renamed = await load();
		renamed.rename("Desk key", NOW);
		const used = await load();
		used.recordUse({ newCounter: 4, backedUp: true }, NOW);
		const removed = await load();
		removed.remove(USER, NOW);

		await repository.save(kept);
		await expect(repository.save(renamed)).rejects.toBeInstanceOf(PasskeyNotFoundError);
		await expect(repository.save(used)).rejects.toBeInstanceOf(PasskeyVerificationFailedError);
		await expect(repository.save(removed)).rejects.toBeInstanceOf(PasskeyNotFoundError);
	});
});

describe("PrismaWebAuthnChallengeRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaWebAuthnChallengeRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("adds, finds and consumes a challenge once, and retires expired ones", async () => {
		const challenge = WebAuthnChallenge.forRegistration({ id: "wc-1", userId: USER, challengeHash: "digest" }, NOW);
		prisma
			.answer(
				"webAuthnChallenge.findFirst",
				{ id: "wc-1", userId: USER, purpose: "REGISTRATION", challengeHash: "digest", loginChallengeId: null, expiresAt: BigInt(LATER), consumedAt: null },
				null,
			)
			.answer("webAuthnChallenge.updateMany", { count: 1 }, { count: 0 }, { count: 4 });

		await repository.add(challenge);
		await expect(repository.findById("wc-1")).resolves.toMatchObject({ id: "wc-1" });
		await expect(repository.findById("wc-1")).resolves.toBeNull();
		await repository.saveConsumed(challenge);
		challenge.consumeFor({ purpose: "REGISTRATION", userId: USER }, NOW);
		await repository.saveConsumed(challenge);
		await expect(repository.saveConsumed(challenge)).rejects.toBeInstanceOf(PasskeyChallengeInvalidError);
		await expect(repository.retireExpired(LATER, RETENTION_MS)).resolves.toBe(4);
	});
});

describe("PrismaMfaRecoveryRequestRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaMfaRecoveryRequestRepository(prisma.client);
	const reviewer = { userId: ADMIN, isEligibleSuperAdmin: true };
	const stored = {
		id: "r-1",
		userId: USER,
		status: "PENDING",
		requestedAt: BigInt(NOW),
		reviewedBy: null,
		reviewedAt: null,
		scheduledUnlockAt: null,
		completedAt: null,
		notes: null,
	};

	beforeEach(() => {
		prisma.reset();
	});

	async function load(row: object): Promise<MfaRecoveryRequest> {
		prisma.answer("mfaRecoveryRequest.findUnique", row);
		const request = await repository.findById("r-1");
		if (request === null) {
			throw new Error("the request fixture did not load");
		}
		return request;
	}

	it("locks opening, knows an open request, and lists the due approvals", async () => {
		prisma
			.answer("mfaRecoveryRequest.findFirst", { id: "r-1" }, null)
			.answer("mfaRecoveryRequest.findMany", [{ id: "r-1" }])
			.answer("mfaRecoveryRequest.findUnique", null);

		await repository.lockOpeningFor(USER);
		await expect(repository.hasOpenRequest(USER)).resolves.toBe(true);
		await expect(repository.hasOpenRequest(USER)).resolves.toBe(false);
		await expect(repository.findDueApprovedIds(NOW)).resolves.toEqual(["r-1"]);
		await expect(repository.findById("r-1")).resolves.toBeNull();
	});

	it("opens a request with its audit row", async () => {
		const request = MfaRecoveryRequest.open({ id: "r-1", userId: USER, notes: "lost phone", userHasTwoFactor: true, userHasOpenRequest: false, origin: ORIGIN }, NOW);

		await repository.add(request);

		expect(prisma.operations()).toEqual(["mfaRecoveryRequest.create", "mfaRecoveryAuditLog.create"]);
		expect(prisma.argsOf("mfaRecoveryAuditLog.create")).toMatchObject([{ data: { requestId: "r-1", action: "mfa_recovery.requested", correlationId: "corr-1" } }]);
	});

	it("saves a review once, refusing a request reviewed concurrently", async () => {
		prisma.answer("mfaRecoveryRequest.updateMany", { count: 1 }, { count: 0 });
		const request = await load(stored);
		request.review(reviewer, "APPROVED", { recoveryDelayMs: RETENTION_MS, notes: undefined, origin: ORIGIN }, NOW);
		const lost = await load(stored);
		lost.review(reviewer, "DENIED", { recoveryDelayMs: RETENTION_MS, notes: "no", origin: ORIGIN }, NOW);
		prisma.answer("mfaRecoveryRequest.updateMany", { count: 1 }, { count: 0 });

		await expect(repository.save(request)).resolves.toBe(true);
		await expect(repository.save(lost)).rejects.toBeInstanceOf(MfaRecoveryNotPendingError);
	});

	it("completes a due approval, clearing the second factor, or reports it lost; an unchanged request writes nothing", async () => {
		const approved = { ...stored, status: "APPROVED", reviewedBy: ADMIN, reviewedAt: BigInt(NOW), scheduledUnlockAt: BigInt(NOW) };
		const completing = await load(approved);
		completing.complete(BACKGROUND_AUDIT_ORIGIN, LATER);
		const racing = await load(approved);
		racing.complete(BACKGROUND_AUDIT_ORIGIN, LATER);
		const untouched = await load(approved);
		prisma.reset();
		prisma.answer("mfaRecoveryRequest.updateMany", { count: 1 }, { count: 0 });

		await expect(repository.save(completing)).resolves.toBe(true);
		await expect(repository.save(racing)).resolves.toBe(false);
		await expect(repository.save(untouched)).resolves.toBe(false);

		expect(prisma.operations()).toEqual([
			"mfaRecoveryRequest.updateMany",
			"user.update",
			"backupCode.updateMany",
			"webAuthnCredential.updateMany",
			"twoFactorPendingSetup.deleteMany",
			"mfaRecoveryAuditLog.create",
			"mfaRecoveryRequest.updateMany",
		]);
		expect(prisma.argsOf("backupCode.updateMany")).toMatchObject([{ data: { deletedBy: ADMIN } }]);
	});
});

describe("PrismaImpersonationSessionRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaImpersonationSessionRepository(prisma.client);
	const admin: ImpersonationParty = { userId: ADMIN, isSuperAdmin: true, isActive: true, isDeleted: false };
	const target: ImpersonationParty = { userId: USER, isSuperAdmin: false, isActive: true, isDeleted: false };

	beforeEach(() => {
		prisma.reset();
	});

	function started(): ImpersonationSession {
		return ImpersonationSession.start(
			{
				id: "imp-1",
				impersonator: admin,
				target,
				targetUserId: USER,
				impersonatorHasLiveSession: false,
				supportAccessGrantIds: ["g-1"],
				origin: ORIGIN,
				actionStartedAt: NOW,
			},
			NOW,
		).session;
	}

	it("finds a session and knows whether an administrator has a live one", async () => {
		prisma
			.answer(
				"impersonationSession.findUnique",
				{
					id: "imp-1",
					impersonatorId: ADMIN,
					targetUserId: USER,
					startedAt: BigInt(NOW),
					expiresAt: BigInt(LATER),
					endedAt: null,
					endedBy: null,
					ipAddress: null,
					userAgent: null,
					supportAccessGrantIds: [],
				},
				null,
			)
			.answer("impersonationSession.findFirst", { id: "imp-1" }, null);

		await expect(repository.findById("imp-1")).resolves.toMatchObject({ id: "imp-1" });
		await expect(repository.findById("imp-1")).resolves.toBeNull();
		await expect(repository.hasLiveSessionFor(ADMIN, NOW)).resolves.toBe(true);
		await expect(repository.hasLiveSessionFor(ADMIN, NOW)).resolves.toBe(false);
	});

	it("adds a session with its START row, and stops it once with its STOP row", async () => {
		prisma.answer("impersonationSession.updateMany", { count: 1 }, { count: 0 });
		const session = started();

		await repository.add(session);
		await repository.saveEnded(session);
		session.stop({ impersonatorId: ADMIN, targetUserId: USER }, ORIGIN, NOW, LATER);
		await repository.saveEnded(session);
		await expect(repository.saveEnded(session)).rejects.toBeInstanceOf(ImpersonationSessionInvalidError);

		expect(prisma.argsOf("impersonationSession.updateMany")).toMatchObject([{ data: { endedAt: LATER, endedBy: ADMIN, endReason: "STOPPED" } }, {}]);
		expect(prisma.callsTo("impersonationAuditLog.create").length).toBeGreaterThan(1);
	});
});

describe("PrismaPasswordResetTokenRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaPasswordResetTokenRepository(prisma.client);
	const row = { id: "rt-1", userId: USER, token: "hash", tokenDigest: "digest", expiresAt: BigInt(LATER), usedAt: null };

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a usable token by digest, ignoring a legacy row without one", async () => {
		prisma.answer("passwordResetToken.findFirst", row, { ...row, tokenDigest: null }, null);

		await expect(repository.findUsableByDigest("digest", NOW)).resolves.toMatchObject({ id: "rt-1" });
		await expect(repository.findUsableByDigest("digest", NOW)).resolves.toBeNull();
		await expect(repository.findUsableByDigest("digest", NOW)).resolves.toBeNull();
	});

	it("adds, consumes once, expires open tokens and retires stale ones", async () => {
		prisma.answer("passwordResetToken.updateMany", { count: 1 }, { count: 1 }, { count: 0 }, { count: 2 });
		const token = PasswordResetToken.issue({ id: "rt-1", userId: USER, tokenHash: "hash", tokenDigest: "digest" }, NOW);

		await repository.add(token);
		await repository.saveConsumed(token);
		await repository.expireOpenTokensOf(USER, NOW);
		token.consume(NOW);
		await repository.saveConsumed(token);
		await expect(repository.saveConsumed(token)).rejects.toBeInstanceOf(PasswordResetTokenInvalidError);
		await expect(repository.retireStale(NOW, RETENTION_MS, RETENTION_MS)).resolves.toBe(2);
	});
});

describe("PrismaMagicLinkRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaMagicLinkRepository(prisma.client);
	const row = { id: "ml-1", userId: USER, tokenDigest: "digest", codeHash: "code-hash", expiresAt: BigInt(LATER), usedAt: null, failedCodeAttempts: 1 };

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a usable link by digest and the account's newest usable link, or nothing", async () => {
		prisma.answer("magicLinkToken.findFirst", row, null, { ...row, usedAt: BigInt(NOW) }, null);

		await expect(repository.findUsableByDigest("digest", NOW)).resolves.toMatchObject({ id: "ml-1", snapshot: { expiresAt: LATER, usedAt: null, failedCodeAttempts: 1 } });
		await expect(repository.findUsableByDigest("digest", NOW)).resolves.toBeNull();
		await expect(repository.findLatestUsableOf(USER, NOW)).resolves.toMatchObject({ snapshot: { usedAt: NOW } });
		await expect(repository.findLatestUsableOf(USER, NOW)).resolves.toBeNull();
		expect(prisma.callsTo("magicLinkToken.findFirst").at(-1)).toMatchObject([{ where: { userId: USER, usedAt: null, isDeleted: false }, orderBy: { createdAt: "desc" } }]);
	});

	it("adds a link, expires open ones just before now, and consumes by compare-and-set", async () => {
		prisma.answer("magicLinkToken.updateMany", { count: 3 }, { count: 1 }, { count: 0 });
		const link = MagicLink.issue({ id: "ml-1", userId: USER, tokenDigest: "digest", codeHash: "code-hash" }, NOW);

		await repository.add(link);
		await repository.expireOpenLinksOf(USER, NOW);
		await expect(repository.saveConsumed(link)).resolves.toBe(false);
		expect(link.tryConsume(NOW)).toBe(true);
		await expect(repository.saveConsumed(link)).resolves.toBe(true);
		await expect(repository.saveConsumed(link)).resolves.toBe(false);

		expect(prisma.callsTo("magicLinkToken.create")).toMatchObject([
			[{ data: { id: "ml-1", userId: USER, tokenDigest: "digest", codeHash: "code-hash", failedCodeAttempts: 0 } }],
		]);
		expect(prisma.callsTo("magicLinkToken.updateMany").at(0)).toMatchObject([{ data: { expiresAt: NOW - 1 } }]);
	});

	it("counts a wrong code with one conditional increment, or nothing for a link no longer usable", async () => {
		prisma.answer("magicLinkToken.updateManyAndReturn", [{ failedCodeAttempts: 2 }], []);

		await expect(repository.recordFailedCode("ml-1", NOW)).resolves.toBe(2);
		await expect(repository.recordFailedCode("ml-1", NOW)).resolves.toBeNull();
		expect(prisma.callsTo("magicLinkToken.updateManyAndReturn").at(0)).toMatchObject([{ data: { failedCodeAttempts: { increment: 1 } } }]);
	});

	it("retires used and expired links in one soft-delete", async () => {
		prisma.answer("magicLinkToken.updateMany", { count: 4 });

		await expect(repository.retireStale(NOW, RETENTION_MS, RETENTION_MS)).resolves.toBe(4);
		expect(prisma.callsTo("magicLinkToken.updateMany").at(0)).toMatchObject([{ data: { isDeleted: true, deletedAt: NOW } }]);
	});
});

describe("PrismaUserProfileRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaUserProfileRepository(prisma.client, createTestPublicUrls().resolve);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a live profile and reads the own profile", async () => {
		prisma.answer("user.findFirst", { id: USER, fullName: "Ann", profileVersion: 2 }, null, null);

		await expect(repository.findLive(USER)).resolves.toMatchObject({ userId: USER, concurrencyToken: 2 });
		await expect(repository.findLive(USER)).resolves.toBeNull();
		await expect(repository.readOwnProfile(USER)).resolves.toBeNull();
	});

	it("saves a chosen language and an edit against the version read", async () => {
		prisma.answer("user.updateMany", { count: 1 });
		const profile = UserProfile.rehydrate({ userId: USER, fullName: "Ann", version: 2 });
		profile.chooseLanguage("ms", NOW);
		profile.edit(2, { fullName: "Ann Lee" }, NOW);
		const unchanged = UserProfile.rehydrate({ userId: USER, fullName: "Ann", version: 2 });
		const versionOnly = UserProfile.rehydrate({ userId: USER, fullName: "Ann", version: 2 });
		versionOnly.edit(2, {}, NOW);

		await repository.save(profile);
		await repository.save(unchanged);
		await repository.save(versionOnly);

		expect(prisma.argsOf("user.updateMany")).toMatchObject([
			{ data: { locale: "ms" } },
			{ data: { fullName: "Ann Lee", profileVersion: { increment: 1 } } },
			{ data: { profileVersion: { increment: 1 } } },
		]);
	});

	it("reports a missing profile, or a concurrent edit of a live one", async () => {
		prisma.answer("user.updateMany", { count: 0 }).answer("user.findFirst", null, { id: USER });
		const languageOnly = UserProfile.rehydrate({ userId: USER, fullName: "Ann", version: 2 });
		languageOnly.chooseLanguage("en", NOW);
		const edited = (): UserProfile => {
			const profile = UserProfile.rehydrate({ userId: USER, fullName: "Ann", version: 2 });
			profile.edit(2, { fullName: "Ann Lee" }, NOW);
			return profile;
		};

		await expect(repository.save(languageOnly)).rejects.toBeInstanceOf(ProfileNotFoundError);
		await expect(repository.save(edited())).rejects.toBeInstanceOf(ProfileNotFoundError);
		await expect(repository.save(edited())).rejects.toBeInstanceOf(ConcurrentModificationError);
	});
});

describe("identity's small persistence adapters", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	it("sets a preference in one upsert and resets it", async () => {
		const preferences = new PrismaUserPreferenceRepository(prisma.client);
		prisma.answer("$queryRaw", [{ key: "board.execution.showSubtasks", value: true, version: 2 }]);

		await expect(preferences.set("p-1", USER, "board.execution.showSubtasks", true)).resolves.toEqual({ key: "board.execution.showSubtasks", value: true, version: 2 });
		await preferences.reset(USER, "board.execution.showSubtasks", USER, NOW);

		expect(prisma.argsOf("userPreference.updateMany")).toEqual([
			{ where: { userId: USER, key: "board.execution.showSubtasks", isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: USER } },
		]);
	});

	it("binds and releases an avatar on the files transaction", async () => {
		const { avatars } = new UserAvatarFileScopeFactory().create(prisma.client);

		await avatars.bindReadyAvatar(USER, "f-1", NOW);
		await avatars.releaseFile("f-1", USER, NOW);

		expect(prisma.argsOf("userAvatar.upsert")).toMatchObject([{ where: { userId: USER }, update: { fileId: "f-1", isDeleted: false } }]);
		expect(prisma.argsOf("userAvatar.updateMany")).toMatchObject([{ where: { fileId: "f-1", isDeleted: false }, data: { isDeleted: true } }]);
	});

	it("reads the recent access changes, continuing after a cursor", async () => {
		const feed = new PrismaAuthorizationChangeFeedReadRepository(prisma.transactions());
		prisma.answer("$queryRaw", [{ id: USER, authorizationChangedAt: BigInt(NOW) }]);

		await expect(feed.changedWithin(RETENTION_MS, null, 10)).resolves.toEqual([{ userId: USER, changedAt: NOW }]);
		await feed.changedWithin(RETENTION_MS, { userId: USER, changedAt: NOW }, 10);

		expect(prisma.sqlOf("$queryRaw").every((sql) => sql.includes('ORDER BY "authorizationChangedAt", id'))).toBe(true);
	});

	it("registers the avatar file rule and its in-transaction handlers", () => {
		const access = new FileCategoryAccessRegistry();
		const handlers = new InTransactionEventRegistry();

		new IdentityFileRegistrations(access, handlers).onModuleInit();

		expect(handlers.snapshot().length).toBeGreaterThan(0);
	});
});

describe("identity ports for other contexts", () => {
	const prisma = new RecordingPrisma();
	const events = new TransactionalEventCollector();
	const ports = createIdentityTransactionalPorts(prisma.client, { newId: (): string => USER }, events);
	const CONSUMER_ROLE_ROW = {
		id: "33333333-3333-4333-8333-333333333333",
		name: "Consumer",
		description: null,
		isActive: true,
		isSystem: true,
		isDeleted: false,
		deletedAt: null,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("revokes every session of the given users once, by a user or the system, and nothing for none", async () => {
		await ports.sessions.revokeAllSessions([], { kind: "user", userId: ADMIN });
		await ports.sessions.revokeAllSessions([USER, USER], { kind: "user", userId: ADMIN });
		await ports.sessions.revokeAllSessions([USER], { kind: "system", marker: "system:rbac-mutation" });

		expect(prisma.argsOf("refreshToken.updateMany")).toMatchObject([
			{ where: { userId: { in: [USER] } }, data: { deletedBy: ADMIN } },
			{ data: { deletedBy: "system:rbac-mutation" } },
		]);
		expect(events.take()).toHaveLength(2);
		await createIdentityTransactionalPorts(prisma.client, { newId: (): string => USER }, null).sessions.revokeAllSessions([USER], { kind: "user", userId: ADMIN });
	});

	it("finds an account by email and creates one unless the address is taken", async () => {
		prisma
			.answer("user.findUnique", null)
			.answer("user.createMany", { count: 1 }, { count: 0 })
			.answer("signupReferralCode.createMany", { count: 1 })
			.answer("role.findFirst", CONSUMER_ROLE_ROW)
			.answer("user.findFirst", { id: USER, isSuperAdmin: false })
			.answer("userRole.findMany", [])
			.answer("userPermission.findMany", []);

		await expect(ports.accounts.findAccountIdByEmail("ann@acme.test")).resolves.toBeNull();
		await expect(ports.accounts.createAccount({ email: "ann@acme.test", fullName: "Ann", passwordHash: "hash" })).resolves.toEqual({ kind: "created", userId: USER });
		await expect(ports.accounts.createAccount({ email: "ann@acme.test", fullName: "Ann", passwordHash: "hash" })).resolves.toEqual({ kind: "email_taken" });
	});

	it("renames an account, skipping a missing one or an unchanged name, and lists profiles", async () => {
		const login = {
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
			tokenVersion: 1,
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
		prisma.answer("user.findUnique", null, login, login).answer("user.findMany", [{ id: USER, email: "ann@acme.test", fullName: "Ann" }]);

		await ports.accounts.renameAccount(USER, "Ann Lee");
		await ports.accounts.renameAccount(USER, "Ann Lee");
		await ports.accounts.renameAccount(USER, "Ann");
		await expect(ports.accounts.listProfiles([USER])).resolves.toEqual([{ userId: USER, email: "ann@acme.test", fullName: "Ann" }]);
		await createIdentityTransactionalPorts(prisma.client, { newId: (): string => USER }, null).accounts.renameAccount(USER, "Ann Lee");

		expect(prisma.callsTo("user.update")).toHaveLength(2);
	});

	it("reads and updates a consumer claimant, locking the row when asked", async () => {
		prisma
			.answer(
				"user.findFirst",
				{ email: "a@acme.test", phone: "+60", phoneVerifiedAt: BigInt(NOW), pendingAttributionToken: "t", pendingAttributionExpiresAt: BigInt(LATER) },
				{ email: "a@acme.test", phone: null, phoneVerifiedAt: null, pendingAttributionToken: null, pendingAttributionExpiresAt: null },
				null,
			)
			.answer("user.findUnique", { fullName: "Ann" }, null);

		await expect(ports.consumerClaimants.findClaimant(USER, { lock: true })).resolves.toMatchObject({ phoneVerifiedAt: NOW, pendingAttributionExpiresAt: LATER });
		await expect(ports.consumerClaimants.findClaimant(USER, { lock: false })).resolves.toMatchObject({ phoneVerifiedAt: null, pendingAttributionExpiresAt: null });
		await expect(ports.consumerClaimants.findClaimant(USER, { lock: false })).resolves.toBeNull();
		await expect(ports.consumerClaimants.displayName(USER)).resolves.toBe("Ann");
		await expect(ports.consumerClaimants.displayName(USER)).resolves.toBeNull();
		await ports.consumerClaimants.markPhoneVerified(USER, "+60", NOW);

		expect(prisma.sqlOf("$queryRaw")).toEqual(['SELECT id FROM "User" WHERE id = ? FOR UPDATE']);
	});
});

describe("IdentityScopeFactory", () => {
	it("builds identity's repositories on the unit-of-work transaction", async () => {
		const built = await buildProviders([AuditTrailService, NotificationsTransactionalPortsFactory]);
		const prisma = new RecordingPrisma();
		const factory = new IdentityScopeFactory({
			notifications: built.moduleRef.get(NotificationsTransactionalPortsFactory),
			auditTrail: built.moduleRef.get(AuditTrailService),
			config: built.moduleRef.get(TypedConfigService),
			resolvePublicUrl: createTestPublicUrls().resolve,
		});

		const scope = factory.create(prisma.client, new TransactionalEventCollector());

		expect(Object.keys(scope)).toContain("profiles");
		await scope.emails.sendPasswordChangedEmail("ann@acme.test");
		expect(prisma.operations()).toEqual(["emailLog.createMany"]);
		await built.moduleRef.close();
	});
});
