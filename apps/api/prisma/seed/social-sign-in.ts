import type { User } from "@prisma/client";
import { DEMO_CUSTOMERS, PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";

import { socialIdentitySeedRow, socialSignInAttemptSeedRow, type SocialIdentitySeed, type SocialSignInAttemptSeedOutcome } from "@kit/social-sign-in";

import { getApiConfig } from "../../src/config/api-config";
import { prisma } from "./client";

// Social sign-in (@kit/social-sign-in): linked identities and started sign-ins in every state the flow produces. The
// kit's seed builders fill every column the way the running code would; subjects are made up (never a real account's).

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** Minutes after use or expiry the daily cleanup retired a seeded attempt (it retires a day after). */
const ATTEMPT_RETIRED_AFTER_MINUTES = 24 * 60;

/** One seeded linked identity, by the owner's email. */
interface IdentitySeed extends Omit<SocialIdentitySeed, "userId"> {
	readonly ownerEmail: string;
	/** Unlinked from the account page this many days ago (soft-deleted), or `null` while linked. */
	readonly unlinkedDaysAgo: number | null;
}

/**
 * Linked identities covering each provider, a verified and an unverified email, a provider that sent no email or name,
 * linked-only and signed-in identities, and one unlinked (soft-deleted) link.
 */
const IDENTITY_SEEDS: readonly IdentitySeed[] = [
	{
		ownerEmail: PLATFORM_ACCOUNTS.customer.email,
		provider: "GOOGLE",
		subject: "seed-google-104857600001",
		email: PLATFORM_ACCOUNTS.customer.email,
		emailVerified: true,
		displayName: "Demo User",
		linkedDaysAgo: 40,
		lastSignInDaysAgo: 1,
		unlinkedDaysAgo: null,
	},
	{
		ownerEmail: PLATFORM_ACCOUNTS.customer.email,
		provider: "GITHUB",
		subject: "seed-github-58120001",
		email: "demo-user@users.noreply.github.com",
		emailVerified: true,
		displayName: "demo-user",
		linkedDaysAgo: 12,
		lastSignInDaysAgo: null,
		unlinkedDaysAgo: null,
	},
	{
		ownerEmail: DEMO_CUSTOMERS.alice.email,
		provider: "APPLE",
		subject: "seed-apple-000123.0001",
		email: "x7k2p9@privaterelay.appleid.com",
		emailVerified: true,
		displayName: null,
		linkedDaysAgo: 30,
		lastSignInDaysAgo: 3,
		unlinkedDaysAgo: null,
	},
	{
		ownerEmail: DEMO_CUSTOMERS.alice.email,
		provider: "MICROSOFT",
		subject: "seed-microsoft-AAAAAAAAAAAAAAAAAAAAAOW",
		email: "alice.johnson@contoso.example",
		emailVerified: false,
		displayName: "Alice Johnson",
		linkedDaysAgo: 20,
		lastSignInDaysAgo: 5,
		unlinkedDaysAgo: null,
	},
	{
		ownerEmail: DEMO_CUSTOMERS.henry.email,
		provider: "FACEBOOK",
		subject: "seed-facebook-10160000000000001",
		email: null,
		emailVerified: false,
		displayName: null,
		linkedDaysAgo: 60,
		lastSignInDaysAgo: 45,
		unlinkedDaysAgo: 10,
	},
];

/** One seeded attempt, by the email of the account a `LINK` attempt links to (`null` for a `SIGN_IN`). */
interface AttemptSeed {
	readonly linkingEmail: string | null;
	readonly provider: SocialIdentitySeed["provider"];
	readonly outcome: SocialSignInAttemptSeedOutcome;
	readonly minutesAgo: number;
	readonly retired: boolean;
}

/** Started sign-ins: open, completed and expired; sign-ins and links; one retired by the cleanup. */
const ATTEMPT_SEEDS: readonly AttemptSeed[] = [
	{ linkingEmail: null, provider: "GOOGLE", outcome: "open", minutesAgo: 2, retired: false },
	{ linkingEmail: null, provider: "APPLE", outcome: "completed", minutesAgo: 30, retired: false },
	{ linkingEmail: PLATFORM_ACCOUNTS.customer.email, provider: "GITHUB", outcome: "completed", minutesAgo: 120, retired: false },
	{ linkingEmail: DEMO_CUSTOMERS.alice.email, provider: "MICROSOFT", outcome: "expired", minutesAgo: 45, retired: false },
	{ linkingEmail: null, provider: "FACEBOOK", outcome: "expired", minutesAgo: 3 * 24 * 60, retired: true },
];

/**
 * Linked identities (@kit/social-sign-in's builder fills every column), the unlinked one soft-deleted as the account
 * page does.
 */
export async function createSocialIdentities(users: readonly User[]): Promise<void> {
	const now: number = Date.now();
	for (const seed of IDENTITY_SEEDS) {
		const owner = users.find((user) => user.email === seed.ownerEmail && user.isActive);
		if (owner === undefined) continue;
		const row = socialIdentitySeedRow(
			{
				userId: owner.id,
				provider: seed.provider,
				subject: seed.subject,
				email: seed.email,
				emailVerified: seed.emailVerified,
				displayName: seed.displayName,
				linkedDaysAgo: seed.linkedDaysAgo,
				lastSignInDaysAgo: seed.lastSignInDaysAgo,
			},
			now,
		);
		const deletedAt: number | null = seed.unlinkedDaysAgo === null ? null : now - seed.unlinkedDaysAgo * DAY_MS;
		await prisma.socialIdentity.create({ data: { ...row, isDeleted: deletedAt !== null, deletedAt, updatedAt: deletedAt ?? row.updatedAt } });
	}
}

/** Started social sign-ins and links, returning to the web app's callback page as a browser sign-in would. */
export async function createSocialSignInAttempts(users: readonly User[]): Promise<void> {
	const now: number = Date.now();
	const returnUrl = `${getApiConfig().clientApps.webUrl}/auth/social/callback`;
	for (const [index, seed] of ATTEMPT_SEEDS.entries()) {
		const linking = seed.linkingEmail === null ? null : users.find((user) => user.email === seed.linkingEmail && user.isActive);
		if (linking === undefined) continue;
		const row = socialSignInAttemptSeedRow(
			{
				key: `${seed.provider}-${String(index)}`,
				provider: seed.provider,
				purpose: linking === null ? "SIGN_IN" : "LINK",
				userId: linking?.id ?? null,
				returnUrl,
				outcome: seed.outcome,
				minutesAgo: seed.minutesAgo,
			},
			now,
		);
		const deletedAt: number | null = seed.retired ? (row.usedAt ?? row.expiresAt) + ATTEMPT_RETIRED_AFTER_MINUTES * MINUTE_MS : null;
		await prisma.socialSignInAttempt.create({ data: { ...row, isDeleted: seed.retired, deletedAt } });
	}
}
