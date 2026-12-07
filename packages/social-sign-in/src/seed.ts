import { tokenDigest } from "@kit/encryption";

import type { SocialProvider, SocialSignInPurpose } from "./contracts/index";
import { pkceChallengeOf } from "./pkce";
import { DEFAULT_SOCIAL_SIGN_IN_TTL_MS } from "./social-sign-in-attempt";

// Seed builders (packages plan R10): the product picks what happened; these fill every column the way the running
// code would have, so seeded rows look like real ones and seed coverage sees every column filled.

/** Milliseconds in a minute. */
const MINUTE_MS = 60_000;

/** Milliseconds in a day. */
const DAY_MS = 86_400_000;

/** Minutes after its start that a seeded `completed` attempt came back from the provider. */
const COMPLETED_AFTER_MINUTES = 1;

/** One seeded linked identity as the product describes it. */
export interface SocialIdentitySeed {
	readonly userId: string;
	readonly provider: SocialProvider;
	/** The provider's id for the person (any stable string; never a real account's). */
	readonly subject: string;
	readonly email: string | null;
	readonly emailVerified: boolean;
	readonly displayName: string | null;
	/** Days before the seed's `now` the identity was linked. */
	readonly linkedDaysAgo: number;
	/** Days before `now` of the last sign-in through it; `null` when it was only linked. */
	readonly lastSignInDaysAgo: number | null;
}

/** A `SocialIdentity` row (without its id), every column the flow writes filled. */
export interface SocialIdentitySeedRow {
	readonly userId: string;
	readonly provider: SocialProvider;
	readonly subject: string;
	readonly email: string | null;
	readonly emailVerified: boolean;
	readonly displayName: string | null;
	readonly lastSignInAt: number | null;
	readonly createdAt: number;
	readonly updatedAt: number;
}

/**
 * A seeded linked identity; a last sign-in before the link throws a `RangeError` (the clock contradicts the story).
 *
 * **How to use:** `prisma.socialIdentity.create({ data: socialIdentitySeedRow({ userId, provider: "GOOGLE", … }, now) })`.
 * **Where to use:** the product's development seed.
 * **Design:** Builder — the product picks the story, the kit fills the columns as the flow would.
 */
export function socialIdentitySeedRow(seed: SocialIdentitySeed, now: number): SocialIdentitySeedRow {
	if (seed.lastSignInDaysAgo !== null && seed.lastSignInDaysAgo > seed.linkedDaysAgo) {
		throw new RangeError(`seeded ${seed.provider} identity ${seed.subject} signed in before it was linked`);
	}
	const createdAt = now - seed.linkedDaysAgo * DAY_MS;
	const lastSignInAt = seed.lastSignInDaysAgo === null ? null : now - seed.lastSignInDaysAgo * DAY_MS;
	return {
		userId: seed.userId,
		provider: seed.provider,
		subject: seed.subject,
		email: seed.email,
		emailVerified: seed.emailVerified,
		displayName: seed.displayName,
		lastSignInAt,
		createdAt,
		updatedAt: lastSignInAt ?? createdAt,
	};
}

/** What became of a seeded sign-in attempt. */
export type SocialSignInAttemptSeedOutcome = "open" | "completed" | "expired";

/** One seeded attempt as the product describes it. */
export interface SocialSignInAttemptSeed {
	/** Unique per seeded attempt: its secrets are derived from it (never real ones). */
	readonly key: string;
	readonly provider: SocialProvider;
	readonly purpose: SocialSignInPurpose;
	/** The account of a `LINK` attempt; `null` for `SIGN_IN`. */
	readonly userId: string | null;
	readonly returnUrl: string;
	readonly outcome: SocialSignInAttemptSeedOutcome;
	/** How long before the seed's `now` the attempt was started. */
	readonly minutesAgo: number;
}

/** A `SocialSignInAttempt` row (without its id), every column filled. */
export interface SocialSignInAttemptSeedRow {
	readonly provider: SocialProvider;
	readonly purpose: SocialSignInPurpose;
	readonly userId: string | null;
	readonly stateDigest: string;
	readonly bindingDigest: string;
	readonly codeVerifier: string;
	readonly nonce: string;
	readonly returnUrl: string;
	readonly expiresAt: number;
	readonly usedAt: number | null;
	readonly createdAt: number;
	readonly updatedAt: number;
}

/**
 * A seeded attempt: `open` ones are inside their ten minutes, `completed` ones came back a minute after the start (and
 * may have aged past their ten minutes since), and `expired` ones ran out unused. A story the clock contradicts (an
 * `open` attempt past its lifetime, an `expired` one within it, a `completed` one that came back after `now`) or a
 * `LINK` without an account throws a `RangeError`.
 *
 * **How to use:** `prisma.socialSignInAttempt.create({ data: socialSignInAttemptSeedRow({ key: "alice-github", … }, now) })`.
 * **Where to use:** the product's development seed.
 * **Design:** Builder — the kit fills the columns as the flow would; the secrets are derived, never random, so reseeding is stable.
 */
export function socialSignInAttemptSeedRow(seed: SocialSignInAttemptSeed, now: number): SocialSignInAttemptSeedRow {
	if ((seed.purpose === "LINK") !== (seed.userId !== null)) {
		throw new RangeError(`seeded social sign-in attempt "${seed.key}" is ${seed.purpose} but ${seed.userId === null ? "has no" : "names an"} account`);
	}
	const createdAt = now - seed.minutesAgo * MINUTE_MS;
	const expiresAt = createdAt + DEFAULT_SOCIAL_SIGN_IN_TTL_MS;
	const expired = expiresAt < now;
	const usedAt = seed.outcome === "completed" ? createdAt + COMPLETED_AFTER_MINUTES * MINUTE_MS : null;
	const contradicted: boolean = { open: expired, expired: !expired, completed: usedAt !== null && usedAt > now }[seed.outcome];
	if (contradicted) {
		throw new RangeError(`seeded social sign-in attempt "${seed.key}" is ${seed.outcome} but was started ${String(seed.minutesAgo)} minutes ago`);
	}
	const secret = (purpose: string): string => tokenDigest(`seed-social-sign-in:${seed.key}:${purpose}`);
	return {
		provider: seed.provider,
		purpose: seed.purpose,
		userId: seed.userId,
		stateDigest: tokenDigest(secret("state")),
		bindingDigest: tokenDigest(secret("binding")),
		codeVerifier: pkceChallengeOf(secret("verifier")),
		nonce: secret("nonce"),
		returnUrl: seed.returnUrl,
		expiresAt,
		usedAt,
		createdAt,
		updatedAt: usedAt ?? createdAt,
	};
}
