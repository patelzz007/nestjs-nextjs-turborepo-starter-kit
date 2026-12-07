import { tokenDigest } from "@kit/encryption";

import { DEFAULT_MAGIC_LINK_TTL_MS, MAX_MAGIC_LINK_CODE_ATTEMPTS } from "./magic-link";

// Seed builders (packages plan R10): the product picks what happened; these fill every column the way the running
// code would have, so seeded rows look like real ones and seed coverage sees every column filled.

/** Milliseconds in a minute. */
const MINUTE_MS = 60_000;

/** Minutes after its request that a seeded `used` link was opened. */
const USED_AFTER_MINUTES = 2;

/** Wrong codes on a seeded `open` link: one typo, still usable. */
const OPEN_LINK_TYPOS = 1;

/** What became of a seeded link. */
export type MagicLinkSeedOutcome = "open" | "used" | "expired" | "spent";

/** One seeded link as the product describes it. */
export interface MagicLinkSeed {
	/** Unique per seeded link: its token is derived from it (never a real secret). */
	readonly key: string;
	readonly userId: string;
	readonly outcome: MagicLinkSeedOutcome;
	/** How long before the seed's `now` the link was requested. */
	readonly minutesAgo: number;
	/** The product's password hash of a code (hashing is the product's, R10). */
	readonly codeHash: string;
}

/** A `MagicLinkToken` row (without its id), every column the flow writes filled. */
export interface MagicLinkSeedRow {
	readonly userId: string;
	readonly tokenDigest: string;
	readonly codeHash: string;
	readonly expiresAt: number;
	readonly usedAt: number | null;
	readonly failedCodeAttempts: number;
	readonly createdAt: number;
	readonly updatedAt: number;
}

/**
 * A seeded link row: requested `minutesAgo` before `now`; `open` links are still within their lifetime, `used` ones were
 * opened two minutes after the request (and may have aged past their lifetime since), `expired` ones ran out unused,
 * and `spent` ones took every wrong code (at any age). A story the clock contradicts throws a `RangeError`: an `open`
 * link past its lifetime, an `expired` one still within it, or a `used` one opened after `now`.
 *
 * **How to use:** `prisma.magicLinkToken.create({ data: magicLinkSeedRow({ key: "alice-open", userId, outcome: "open", minutesAgo: 3, codeHash }, now) })`.
 * **Where to use:** the product's development seed.
 * **Design:** Builder — the product picks the story, the kit fills the columns as the flow would.
 */
export function magicLinkSeedRow(seed: MagicLinkSeed, now: number): MagicLinkSeedRow {
	const createdAt: number = now - seed.minutesAgo * MINUTE_MS;
	const expiresAt: number = createdAt + DEFAULT_MAGIC_LINK_TTL_MS;
	const expired: boolean = expiresAt < now;
	const usedAt: number | null = seed.outcome === "used" ? createdAt + USED_AFTER_MINUTES * MINUTE_MS : null;
	const contradicted: boolean = { open: expired, expired: !expired, used: usedAt !== null && usedAt > now, spent: false }[seed.outcome];
	if (contradicted) {
		throw new RangeError(`seeded magic link "${seed.key}" is ${seed.outcome} but was requested ${String(seed.minutesAgo)} minutes ago`);
	}
	const failedCodeAttempts: number = { open: OPEN_LINK_TYPOS, used: 0, expired: 0, spent: MAX_MAGIC_LINK_CODE_ATTEMPTS }[seed.outcome];
	return {
		userId: seed.userId,
		tokenDigest: tokenDigest(`seed-magic-link:${seed.key}`),
		codeHash: seed.codeHash,
		expiresAt,
		usedAt,
		failedCodeAttempts,
		createdAt,
		updatedAt: usedAt ?? createdAt,
	};
}
