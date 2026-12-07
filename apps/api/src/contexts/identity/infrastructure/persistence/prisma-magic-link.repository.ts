import type { Prisma } from "@prisma/client";
import { MagicLink, MAX_MAGIC_LINK_CODE_ATTEMPTS, type MagicLinkRepository } from "@kit/magic-link";

import { epochOrNull } from "./identity-row.mappers";

/** The columns a link is rebuilt from. */
const MAGIC_LINK_SELECT = {
	id: true,
	userId: true,
	tokenDigest: true,
	codeHash: true,
	expiresAt: true,
	usedAt: true,
	failedCodeAttempts: true,
} satisfies Prisma.MagicLinkTokenSelect;

type MagicLinkRow = Prisma.MagicLinkTokenGetPayload<{ select: typeof MAGIC_LINK_SELECT }>;

/** A stored row as the kit's entity. */
function magicLinkOf(row: MagicLinkRow): MagicLink {
	return MagicLink.rehydrate({ ...row, expiresAt: Number(row.expiresAt), usedAt: epochOrNull(row.usedAt) });
}

/** The `where` of a usable link at `now` (unused, unexpired, not spent, not retired). */
function usableAt(now: number): Prisma.MagicLinkTokenWhereInput {
	return { usedAt: null, isDeleted: false, expiresAt: { gte: now }, failedCodeAttempts: { lt: MAX_MAGIC_LINK_CODE_ATTEMPTS } };
}

/** `@kit/magic-link`'s repository over Prisma, bound to one unit-of-work transaction. */
export class PrismaMagicLinkRepository implements MagicLinkRepository {
	public constructor(private readonly db: Prisma.TransactionClient) {}

	public async findUsableByDigest(tokenDigest: string, now: number): Promise<MagicLink | null> {
		const row: MagicLinkRow | null = await this.db.magicLinkToken.findFirst({ where: { tokenDigest, ...usableAt(now) }, select: MAGIC_LINK_SELECT });
		return row === null ? null : magicLinkOf(row);
	}

	public async findLatestUsableOf(userId: string, now: number): Promise<MagicLink | null> {
		const row: MagicLinkRow | null = await this.db.magicLinkToken.findFirst({
			where: { userId, ...usableAt(now) },
			orderBy: { createdAt: "desc" },
			select: MAGIC_LINK_SELECT,
		});
		return row === null ? null : magicLinkOf(row);
	}

	public async expireOpenLinksOf(userId: string, now: number): Promise<void> {
		await this.db.magicLinkToken.updateMany({ where: { userId, usedAt: null, isDeleted: false, expiresAt: { gte: now } }, data: { expiresAt: now - 1, updatedAt: now } });
	}

	public async add(link: MagicLink): Promise<void> {
		const { id, userId, tokenDigest, codeHash, expiresAt, failedCodeAttempts } = link.snapshot;
		await this.db.magicLinkToken.create({ data: { id, userId, tokenDigest, codeHash, expiresAt, failedCodeAttempts } });
	}

	public async saveConsumed(link: MagicLink): Promise<boolean> {
		const { usedAt } = link.snapshot;
		if (usedAt === null) {
			return false;
		}
		// The compare-and-set: of two requests presenting the same link, exactly one writes `usedAt`.
		const written = await this.db.magicLinkToken.updateMany({ where: { id: link.id, ...usableAt(usedAt) }, data: { usedAt, updatedAt: usedAt } });
		return written.count === 1;
	}

	public async recordFailedCode(linkId: string, now: number): Promise<number | null> {
		// One conditional increment: concurrent wrong codes each count, and none counts past the limit.
		const counted = await this.db.magicLinkToken.updateManyAndReturn({
			where: { id: linkId, ...usableAt(now) },
			data: { failedCodeAttempts: { increment: 1 }, updatedAt: now },
			select: { failedCodeAttempts: true },
		});
		const [row] = counted;
		return row === undefined ? null : row.failedCodeAttempts;
	}

	public async retireStale(now: number, usedRetentionMs: number, expiredGraceMs: number): Promise<number> {
		// Soft-delete (never DELETE): a retired link keeps its row for the audit trail.
		const result = await this.db.magicLinkToken.updateMany({
			where: { isDeleted: false, OR: [{ usedAt: { not: null, lte: now - usedRetentionMs } }, { usedAt: null, expiresAt: { lte: now - expiredGraceMs } }] },
			data: { isDeleted: true, deletedAt: now, updatedAt: now },
		});
		return result.count;
	}
}
