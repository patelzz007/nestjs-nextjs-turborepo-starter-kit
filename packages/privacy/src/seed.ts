import { ACCOUNT_ERASURE_GRACE_DAYS, type AccountErasureStatus } from "./contracts/account-erasure";

const MS_PER_DAY = 86_400_000;
/** How long ago the completed erasure was carried out, and the cancelled and pending requests were asked. */
const COMPLETED_DAYS_AGO = 3;
const CANCELLED_ASKED_DAYS_AGO = 10;
const CANCELLED_DAYS_AGO = 8;
const PENDING_ASKED_DAYS_AGO = 2;

/** One `AccountErasure` row as a seed writes it: every column has a value (`null` where the state has none). */
export interface AccountErasureSeedRow {
	readonly id: string;
	readonly userId: string;
	readonly status: AccountErasureStatus;
	readonly requestedByUserId: string;
	readonly reason: string | null;
	readonly requestedAt: bigint;
	readonly scheduledFor: bigint;
	readonly cancelledAt: bigint | null;
	readonly cancelledByUserId: string | null;
	readonly completedAt: bigint | null;
}

/** Who the seeded requests are about, and their ids (the product picks deterministic ones). */
export interface AccountErasureSeedInput {
	readonly now: number;
	/** A completed erasure support asked for: the tombstone it left, and the support user. */
	readonly completed: { readonly id: string; readonly userId: string; readonly requestedByUserId: string; readonly reason: string };
	/** A request the person asked for and then cancelled. */
	readonly cancelled: { readonly id: string; readonly userId: string };
	/** A request the person asked for, still in its grace period. */
	readonly pending: { readonly id: string; readonly userId: string };
}

/**
 * `now` moved by `days`, as the BigInt epoch-ms a seed row stores.
 *
 * **Design:** pure helper.
 */
function daysFrom(now: number, days: number): bigint {
	return BigInt(now + days * MS_PER_DAY);
}

/**
 * One request in each state, so screens, the daily run and seed coverage have real rows (packages plan R10).
 *
 * **How to use:** `prisma.accountErasure.createMany({ data: [...accountErasureSeedRows(input)] })`.
 * **Where to use:** a product's seed.
 * **Design:** pure seed builder (no database access — R10).
 */
export function accountErasureSeedRows(input: AccountErasureSeedInput): readonly AccountErasureSeedRow[] {
	const { now, completed, cancelled, pending } = input;
	return [
		{
			id: completed.id,
			userId: completed.userId,
			status: "COMPLETED",
			requestedByUserId: completed.requestedByUserId,
			reason: completed.reason,
			requestedAt: daysFrom(now, -(ACCOUNT_ERASURE_GRACE_DAYS + COMPLETED_DAYS_AGO)),
			scheduledFor: daysFrom(now, -COMPLETED_DAYS_AGO),
			cancelledAt: null,
			cancelledByUserId: null,
			completedAt: daysFrom(now, -COMPLETED_DAYS_AGO),
		},
		{
			id: cancelled.id,
			userId: cancelled.userId,
			status: "CANCELLED",
			requestedByUserId: cancelled.userId,
			reason: null,
			requestedAt: daysFrom(now, -CANCELLED_ASKED_DAYS_AGO),
			scheduledFor: daysFrom(now, ACCOUNT_ERASURE_GRACE_DAYS - CANCELLED_ASKED_DAYS_AGO),
			cancelledAt: daysFrom(now, -CANCELLED_DAYS_AGO),
			cancelledByUserId: cancelled.userId,
			completedAt: null,
		},
		{
			id: pending.id,
			userId: pending.userId,
			status: "PENDING",
			requestedByUserId: pending.userId,
			reason: null,
			requestedAt: daysFrom(now, -PENDING_ASKED_DAYS_AGO),
			scheduledFor: daysFrom(now, ACCOUNT_ERASURE_GRACE_DAYS - PENDING_ASKED_DAYS_AGO),
			cancelledAt: null,
			cancelledByUserId: null,
			completedAt: null,
		},
	];
}
