import { Prisma } from "@prisma/client";
import { epochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { SocialIdentity, SocialSignInAttempt } from "@kit/social-sign-in";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { PrismaSocialIdentityRepository, PrismaSocialSignInAttemptRepository } from "../prisma-social-sign-in.repositories";

const NOW = epochMs(1_800_000_000_000);
const USER = "11111111-1111-4111-8111-111111111111";
const DAY_MS = 86_400_000;

const ATTEMPT_ROW = {
	id: "a-1",
	provider: "GOOGLE",
	purpose: "SIGN_IN",
	userId: null,
	stateDigest: "state-digest",
	bindingDigest: "binding-digest",
	codeVerifier: "verifier",
	nonce: "nonce",
	returnUrl: "https://web.test/auth/social/callback",
	expiresAt: BigInt(NOW + 600_000),
	usedAt: null,
};

const IDENTITY_ROW = {
	id: "i-1",
	userId: USER,
	provider: "GITHUB",
	subject: "42",
	email: null,
	emailVerified: false,
	displayName: "jane",
	createdAt: BigInt(NOW),
	lastSignInAt: BigInt(NOW + 1),
};

function uniqueViolation(index: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test", meta: { driverAdapterError: { cause: { constraint: { index } } } } });
}

describe("PrismaSocialSignInAttemptRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaSocialSignInAttemptRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a live attempt by its state digest, or nothing", async () => {
		prisma.answer("socialSignInAttempt.findFirst", ATTEMPT_ROW, { ...ATTEMPT_ROW, usedAt: BigInt(NOW) }, null);

		await expect(repository.findByStateDigest("state-digest")).resolves.toMatchObject({ id: "a-1", snapshot: { expiresAt: NOW + 600_000, usedAt: null } });
		await expect(repository.findByStateDigest("state-digest")).resolves.toMatchObject({ snapshot: { usedAt: NOW } });
		await expect(repository.findByStateDigest("state-digest")).resolves.toBeNull();
		expect(prisma.firstCall("socialSignInAttempt.findFirst")).toMatchObject([{ where: { stateDigest: "state-digest", isDeleted: false } }]);
	});

	it("adds an attempt, consumes it by compare-and-set, and refuses an unconsumed one", async () => {
		prisma.answer("socialSignInAttempt.updateMany", { count: 1 }, { count: 0 });
		const attempt = SocialSignInAttempt.rehydrate({ ...ATTEMPT_ROW, provider: "GOOGLE", purpose: "SIGN_IN", expiresAt: NOW + 600_000, usedAt: null });

		await repository.add(attempt);
		expect(prisma.firstCall("socialSignInAttempt.create")).toMatchObject([{ data: { id: "a-1", stateDigest: "state-digest", returnUrl: ATTEMPT_ROW.returnUrl } }]);
		await expect(repository.saveConsumed(attempt)).resolves.toBe(false);
		const consumed = SocialSignInAttempt.rehydrate({ ...attempt.snapshot, usedAt: NOW });
		await expect(repository.saveConsumed(consumed)).resolves.toBe(true);
		await expect(repository.saveConsumed(consumed)).resolves.toBe(false);
		expect(prisma.firstCall("socialSignInAttempt.updateMany")).toMatchObject([
			{ where: { id: "a-1", usedAt: null, isDeleted: false, expiresAt: { gte: NOW } }, data: { usedAt: NOW } },
		]);
	});

	it("retires attempts used or expired before the grace, in one soft-delete", async () => {
		prisma.answer("socialSignInAttempt.updateMany", { count: 4 });

		await expect(repository.retireStale(NOW, DAY_MS)).resolves.toBe(4);
		expect(prisma.firstCall("socialSignInAttempt.updateMany")).toMatchObject([
			{
				where: { isDeleted: false, OR: [{ usedAt: { not: null, lte: NOW - DAY_MS } }, { usedAt: null, expiresAt: { lte: NOW - DAY_MS } }] },
				data: { isDeleted: true, deletedAt: NOW },
			},
		]);
	});
});

describe("PrismaSocialIdentityRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaSocialIdentityRepository(prisma.client);
	const identity = SocialIdentity.link(
		{ id: "i-2", userId: USER, profile: { provider: "GOOGLE", subject: "g-1", email: "jane@example.com", emailVerified: true, name: "Jane", pictureUrl: null } },
		NOW,
	);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds identities by provider account, by owner, and lists an account's links", async () => {
		prisma.answer("socialIdentity.findFirst", IDENTITY_ROW, null, { ...IDENTITY_ROW, lastSignInAt: null }, null).answer("socialIdentity.findMany", [IDENTITY_ROW]);

		await expect(repository.findByProviderSubject("GITHUB", "42")).resolves.toMatchObject({ snapshot: { linkedAt: NOW, lastSignInAt: NOW + 1 } });
		await expect(repository.findByProviderSubject("GITHUB", "43")).resolves.toBeNull();
		await expect(repository.findOwnedBy("i-1", USER)).resolves.toMatchObject({ snapshot: { lastSignInAt: null } });
		await expect(repository.findOwnedBy("i-1", "someone-else")).resolves.toBeNull();
		await expect(repository.listOf(USER)).resolves.toHaveLength(1);
		expect(prisma.firstCall("socialIdentity.findMany")).toMatchObject([{ where: { userId: USER, isDeleted: false }, orderBy: { createdAt: "asc" } }]);
	});

	it("adds a link inside a savepoint, reporting a provider account already linked and passing other failures on", async () => {
		prisma.answer("socialIdentity.create", { id: "i-2" }, uniqueViolation("SocialIdentity_provider_subject_key"), uniqueViolation("SocialIdentity_pkey"));

		await expect(repository.add(identity)).resolves.toBe(true);
		await expect(repository.add(identity)).resolves.toBe(false);
		await expect(repository.add(identity)).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
		expect(prisma.sqlOf("$executeRaw")).toEqual([
			"SAVEPOINT social_identity_add",
			"RELEASE SAVEPOINT social_identity_add",
			"SAVEPOINT social_identity_add",
			"ROLLBACK TO SAVEPOINT social_identity_add",
			"SAVEPOINT social_identity_add",
		]);
		expect(prisma.firstCall("socialIdentity.create")).toMatchObject([{ data: { id: "i-2", provider: "GOOGLE", subject: "g-1", createdAt: NOW, updatedAt: NOW } }]);
	});

	it("saves what the provider last said, and unlinks by soft delete", async () => {
		await repository.save(identity);
		identity.recordSignIn({ provider: "GOOGLE", subject: "g-1", email: null, emailVerified: false, name: null, pictureUrl: null }, NOW + 5);
		await repository.save(identity);
		await repository.unlink(identity, NOW + 9);

		expect(prisma.callsTo("socialIdentity.update")).toEqual([
			[{ where: { id: "i-2" }, data: { email: "jane@example.com", emailVerified: true, displayName: "Jane", lastSignInAt: null } }],
			[{ where: { id: "i-2" }, data: { email: null, emailVerified: false, displayName: null, lastSignInAt: NOW + 5, updatedAt: NOW + 5 } }],
		]);
		expect(prisma.firstCall("socialIdentity.updateMany")).toEqual([
			{ where: { id: "i-2", isDeleted: false }, data: { isDeleted: true, deletedAt: NOW + 9, updatedAt: NOW + 9 } },
		]);
	});
});
