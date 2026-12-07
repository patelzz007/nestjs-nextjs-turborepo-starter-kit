import type { Prisma } from "@prisma/client";
import { CaughtValueSchema } from "@workspace/shared";

import { SocialIdentity, SocialSignInAttempt, type SocialIdentityRepository, type SocialProvider, type SocialSignInAttemptRepository } from "@kit/social-sign-in";
import { isUniqueViolationOf } from "../../../../platform/infrastructure/persistence/unique-violation";
import { epochOrNull } from "./identity-row.mappers";

/** The partial unique index on live identities' `(provider, subject)`. */
const LIVE_IDENTITY_INDEX = "SocialIdentity_provider_subject_key";

const ATTEMPT_SELECT = {
	id: true,
	provider: true,
	purpose: true,
	userId: true,
	stateDigest: true,
	bindingDigest: true,
	codeVerifier: true,
	nonce: true,
	returnUrl: true,
	expiresAt: true,
	usedAt: true,
} satisfies Prisma.SocialSignInAttemptSelect;

type AttemptRow = Prisma.SocialSignInAttemptGetPayload<{ select: typeof ATTEMPT_SELECT }>;

/** A stored row as the kit's entity. */
function attemptOf(row: AttemptRow): SocialSignInAttempt {
	return SocialSignInAttempt.rehydrate({ ...row, expiresAt: Number(row.expiresAt), usedAt: epochOrNull(row.usedAt) });
}

/** `@kit/social-sign-in`'s attempt repository over Prisma, bound to one unit-of-work transaction. */
export class PrismaSocialSignInAttemptRepository implements SocialSignInAttemptRepository {
	public constructor(private readonly db: Prisma.TransactionClient) {}

	public async findByStateDigest(stateDigest: string): Promise<SocialSignInAttempt | null> {
		const row: AttemptRow | null = await this.db.socialSignInAttempt.findFirst({ where: { stateDigest, isDeleted: false }, select: ATTEMPT_SELECT });
		return row === null ? null : attemptOf(row);
	}

	public async add(attempt: SocialSignInAttempt): Promise<void> {
		const { id, provider, purpose, userId, stateDigest, bindingDigest, codeVerifier, nonce, returnUrl, expiresAt } = attempt.snapshot;
		await this.db.socialSignInAttempt.create({ data: { id, provider, purpose, userId, stateDigest, bindingDigest, codeVerifier, nonce, returnUrl, expiresAt } });
	}

	public async saveConsumed(attempt: SocialSignInAttempt): Promise<boolean> {
		const { usedAt } = attempt.snapshot;
		if (usedAt === null) {
			return false;
		}
		// The compare-and-set: of two requests completing the same attempt, exactly one writes `usedAt`.
		const written = await this.db.socialSignInAttempt.updateMany({
			where: { id: attempt.id, usedAt: null, isDeleted: false, expiresAt: { gte: usedAt } },
			data: { usedAt, updatedAt: usedAt },
		});
		return written.count === 1;
	}

	public async retireStale(now: number, graceMs: number): Promise<number> {
		// Soft-delete (never DELETE): a retired attempt keeps its row for the audit trail.
		const result = await this.db.socialSignInAttempt.updateMany({
			where: { isDeleted: false, OR: [{ usedAt: { not: null, lte: now - graceMs } }, { usedAt: null, expiresAt: { lte: now - graceMs } }] },
			data: { isDeleted: true, deletedAt: now, updatedAt: now },
		});
		return result.count;
	}
}

const IDENTITY_SELECT = {
	id: true,
	userId: true,
	provider: true,
	subject: true,
	email: true,
	emailVerified: true,
	displayName: true,
	createdAt: true,
	lastSignInAt: true,
} satisfies Prisma.SocialIdentitySelect;

type IdentityRow = Prisma.SocialIdentityGetPayload<{ select: typeof IDENTITY_SELECT }>;

/** A stored row as the kit's entity (the link time is the row's `createdAt`). */
function identityOf(row: IdentityRow): SocialIdentity {
	const { createdAt, lastSignInAt, ...rest } = row;
	return SocialIdentity.rehydrate({ ...rest, linkedAt: Number(createdAt), lastSignInAt: epochOrNull(lastSignInAt) });
}

/** `@kit/social-sign-in`'s identity repository over Prisma, bound to one unit-of-work transaction. */
export class PrismaSocialIdentityRepository implements SocialIdentityRepository {
	public constructor(private readonly db: Prisma.TransactionClient) {}

	public async findByProviderSubject(provider: SocialProvider, subject: string): Promise<SocialIdentity | null> {
		const row: IdentityRow | null = await this.db.socialIdentity.findFirst({ where: { provider, subject, isDeleted: false }, select: IDENTITY_SELECT });
		return row === null ? null : identityOf(row);
	}

	public async listOf(userId: string): Promise<readonly SocialIdentity[]> {
		const rows: IdentityRow[] = await this.db.socialIdentity.findMany({ where: { userId, isDeleted: false }, orderBy: { createdAt: "asc" }, select: IDENTITY_SELECT });
		return rows.map(identityOf);
	}

	public async findOwnedBy(id: string, userId: string): Promise<SocialIdentity | null> {
		const row: IdentityRow | null = await this.db.socialIdentity.findFirst({ where: { id, userId, isDeleted: false }, select: IDENTITY_SELECT });
		return row === null ? null : identityOf(row);
	}

	public async add(identity: SocialIdentity): Promise<boolean> {
		const { id, userId, provider, subject, email, emailVerified, displayName, linkedAt } = identity.snapshot;
		try {
			// A nested savepoint: a unique violation must not abort the surrounding unit of work.
			await this.db.$executeRaw`SAVEPOINT social_identity_add`;
			await this.db.socialIdentity.create({ data: { id, userId, provider, subject, email, emailVerified, displayName, createdAt: linkedAt, updatedAt: linkedAt } });
			await this.db.$executeRaw`RELEASE SAVEPOINT social_identity_add`;
			return true;
		} catch (error) {
			if (isUniqueViolationOf(CaughtValueSchema.safeParse(error).data, LIVE_IDENTITY_INDEX)) {
				await this.db.$executeRaw`ROLLBACK TO SAVEPOINT social_identity_add`;
				return false;
			}
			throw error;
		}
	}

	public async save(identity: SocialIdentity): Promise<void> {
		const { id, email, emailVerified, displayName, lastSignInAt } = identity.snapshot;
		await this.db.socialIdentity.update({
			where: { id },
			data: { email, emailVerified, displayName, lastSignInAt, ...(lastSignInAt === null ? {} : { updatedAt: lastSignInAt }) },
		});
	}

	public async unlink(identity: SocialIdentity, now: number): Promise<void> {
		await this.db.socialIdentity.updateMany({ where: { id: identity.id, isDeleted: false }, data: { isDeleted: true, deletedAt: now, updatedAt: now } });
	}
}
