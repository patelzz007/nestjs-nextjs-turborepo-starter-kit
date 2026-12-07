// The account-erasure seed (ADR 077): one request in each state, and the "Deleted user" tombstone a completed
// erasure leaves behind, so the screens, the job and seed coverage have real rows (every column has a value).
import { accountErasureSeedRows } from "@kit/privacy";
import type { Prisma } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";
import { DAY_MS } from "@workspace/shared";

import { prisma } from "./client";
import { uuid } from "./seed-uuid";
import { EXTRA_SEED_USER_EMAILS } from "./extra-users";

const NAMESPACE = "account-erasures";
const SEED_BCRYPT_ROUNDS = 10;

export interface AccountErasureSeedResult {
	readonly requests: number;
}

/** A completed erasure (support, with a reason) and its tombstone, a cancelled one, and a pending one. */
export async function seedAccountErasures(now: number): Promise<AccountErasureSeedResult> {
	const superAdmin = await prisma.user.findFirstOrThrow({ where: { email: PLATFORM_ACCOUNTS.superAdmin.email, isDeleted: false }, select: { id: true } });
	const [cancelledEmail, pendingEmail] = EXTRA_SEED_USER_EMAILS;
	if (cancelledEmail === undefined || pendingEmail === undefined) {
		throw new Error("the extra seed users are missing");
	}
	const cancelledUser = await prisma.user.findFirstOrThrow({ where: { email: cancelledEmail, isDeleted: false }, select: { id: true } });
	const pendingUser = await prisma.user.findFirstOrThrow({ where: { email: pendingEmail, isDeleted: false }, select: { id: true } });

	const tombstoneId = uuid.uuidFor(NAMESPACE, "user:tombstone");
	const erasedAt = BigInt(now - 3 * DAY_MS);
	const tombstone = {
		email: `erased+${tombstoneId}@erased.invalid`,
		fullName: "Deleted user",
		passwordHash: await bcrypt.hash(uuid.uuidFor(NAMESPACE, "password:tombstone"), SEED_BCRYPT_ROUNDS),
		isActive: false,
		erasedAt,
	};
	await prisma.user.upsert({ where: { id: tombstoneId }, create: { id: tombstoneId, ...tombstone }, update: tombstone });

	// The rows (every column filled) are @kit/privacy's seed builder's (packages plan R10); who they are about is ours.
	const requests: readonly (Prisma.AccountErasureUncheckedCreateInput & { readonly id: string })[] = accountErasureSeedRows({
		now,
		completed: {
			id: uuid.uuidFor(NAMESPACE, "erasure:completed"),
			userId: tombstoneId,
			requestedByUserId: superAdmin.id,
			reason: "Asked by email on 1 October; identity confirmed by phone (ticket 4410)",
		},
		cancelled: { id: uuid.uuidFor(NAMESPACE, "erasure:cancelled"), userId: cancelledUser.id },
		pending: { id: uuid.uuidFor(NAMESPACE, "erasure:pending"), userId: pendingUser.id },
	});
	for (const { id, ...data } of requests) {
		await prisma.accountErasure.upsert({ where: { id }, create: { id, ...data }, update: data });
	}
	return { requests: requests.length };
}
