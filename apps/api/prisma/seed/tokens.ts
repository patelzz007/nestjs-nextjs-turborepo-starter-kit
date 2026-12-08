import type { User } from "@prisma/client";
import * as crypto from "crypto";

import { MAGIC_LINK_CODE_LENGTH, magicLinkSeedRow, type MagicLinkSeedOutcome } from "@kit/magic-link";
import { DEMO_CUSTOMERS, PLATFORM_ACCOUNTS } from "@workspace/demo-accounts";
import { PASSWORD_RESET_LINK_TTL_HOURS } from "@workspace/shared";

import { getApiConfig } from "../../src/config/api-config";
import { TypedConfigService } from "../../src/config/typed-config.service";
import { CryptoService } from "../../src/contexts/identity/infrastructure/security/crypto.service";
import { prisma } from "./client";
import { SEED_BROWSER_PROFILES, SEED_DEVICE_PROFILES, SEED_MOBILE_PROFILES, SEED_SESSION_LOCATIONS, SEED_SIGN_IN_METHODS, seedSessionRow } from "./device-sessions";
import { daysAgo, daysFromNow, randomIpv4, sectionFaker } from "./helpers";

/** Bytes of entropy behind each seeded (never-issued) refresh token secret. */
const SEED_REFRESH_SECRET_BYTES = 32;
const MINUTE_MS = 60_000;

/**
 * Two demo device sessions per active user — one in a browser app (web,
 * merchant or admin) and one in the mobile app (iOS or Android) — with every
 * device detail a real sign-in stores (`seedSessionRow`, through the API's own
 * User-Agent parser and header validation), the sign-in method, the sign-in
 * and last-refresh IPs, the last activity and a location.
 *
 * The token column holds the API's own refresh-token digest (`CryptoService.hashRefreshToken`, the format every
 * sign-in writes today) of a random, discarded secret — never a usable token: these rows populate the device
 * lists, they cannot be used to refresh. Until 2026-12-08 they held bcrypt hashes, the legacy format the API no
 * longer writes; 432 bcrypt runs made this step take 24 s of the CI seed budget (finding recorded in
 * docs/history/PROGRESS-2026-12-08.md).
 *
 * Principle: single source of truth — the seed reuses the API's digest instead of re-implementing a format.
 */
export async function createRefreshTokens(users: User[]): Promise<void> {
	const activeUsers = users.filter((u) => u.isActive);
	const tokenCrypto = new CryptoService(new TypedConfigService(getApiConfig()));
	const hashedSecret = (): string => tokenCrypto.hashRefreshToken(crypto.randomBytes(SEED_REFRESH_SECRET_BYTES).toString("hex"));
	const faker = sectionFaker("refresh-token-sessions");
	for (const u of activeUsers) {
		const browserSignedInAt: number = daysAgo(faker.number.int({ min: 1, max: 6 }));
		const mobileSignedInAt: number = daysAgo(faker.number.int({ min: 1, max: 20 }));
		const browserIp: string = randomIpv4(faker);
		const mobileIp: string = randomIpv4(faker);
		await prisma.refreshToken.createMany({
			data: [
				seedSessionRow({
					userId: u.id,
					tokenHash: hashedSecret(),
					profile: faker.helpers.arrayElement(SEED_BROWSER_PROFILES),
					signInMethod: faker.helpers.arrayElement(SEED_SIGN_IN_METHODS),
					ipAddress: browserIp,
					lastIpAddress: faker.helpers.arrayElement([browserIp, randomIpv4(faker)]),
					location: faker.helpers.arrayElement([...SEED_SESSION_LOCATIONS, null]),
					createdAt: browserSignedInAt,
					lastActiveAt: Date.now() - faker.number.int({ min: 1, max: 600 }) * MINUTE_MS,
					expiresAt: daysFromNow(7),
				}),
				seedSessionRow({
					userId: u.id,
					tokenHash: hashedSecret(),
					profile: faker.helpers.arrayElement(SEED_MOBILE_PROFILES),
					signInMethod: faker.helpers.arrayElement(SEED_SIGN_IN_METHODS),
					ipAddress: mobileIp,
					lastIpAddress: randomIpv4(faker),
					location: faker.helpers.arrayElement(SEED_SESSION_LOCATIONS),
					createdAt: mobileSignedInAt,
					lastActiveAt: Date.now() - faker.number.int({ min: 1, max: 2_000 }) * MINUTE_MS,
					expiresAt: daysFromNow(7),
				}),
			],
		});
	}

	// The developer's non-browser clients: a curl script (device UNKNOWN) and the synthetic login check (device BOT).
	const developer = activeUsers.find((u) => u.email === PLATFORM_ACCOUNTS.developer.email);
	if (developer !== undefined) {
		for (const profile of [SEED_DEVICE_PROFILES.scriptCurl, SEED_DEVICE_PROFILES.uptimeMonitor]) {
			await prisma.refreshToken.create({
				data: seedSessionRow({
					userId: developer.id,
					tokenHash: hashedSecret(),
					profile,
					signInMethod: "PASSWORD",
					ipAddress: randomIpv4(faker),
					lastIpAddress: randomIpv4(faker),
					location: null,
					createdAt: daysAgo(faker.number.int({ min: 1, max: 6 })),
					lastActiveAt: Date.now() - faker.number.int({ min: 1, max: 600 }) * MINUTE_MS,
					expiresAt: daysFromNow(7),
				}),
			});
		}
	}
}

/** Milliseconds per hour — converts the shared reset-link lifetime to an expiry. */
const MS_PER_HOUR = 3_600_000;
/** The cleanup retires an expired token one hour after its expiry (mirrors `TaskScheduleService`). */
const RESET_TOKEN_CLEANUP_GRACE_MS = MS_PER_HOUR;

type ResetTokenState = "pending" | "used" | "expired" | "retired";

/** One seeded reset token: whose, and in which lifecycle state the app would leave it. */
interface ResetTokenSeed {
	readonly email: string;
	readonly state: ResetTokenState;
}

const RESET_TOKEN_SEEDS: readonly ResetTokenSeed[] = [
	{ email: PLATFORM_ACCOUNTS.customer.email, state: "pending" },
	{ email: DEMO_CUSTOMERS.alice.email, state: "pending" },
	{ email: DEMO_CUSTOMERS.henry.email, state: "used" },
	{ email: DEMO_CUSTOMERS.carol.email, state: "expired" },
	{ email: DEMO_CUSTOMERS.alice.email, state: "retired" },
];

/**
 * Password-reset tokens in every state `PasswordResetService` produces, written
 * the way it writes them: bcrypt `token` + SHA-256 `tokenDigest` of a random
 * raw secret (discarded — these links were "emailed"), and `expiresAt` from the
 * shared `PASSWORD_RESET_LINK_TTL_HOURS`. `used` = consumed by a reset
 * (`usedAt`); `expired` = past its lifetime, not yet cleaned up; `retired` =
 * expired and soft-deleted by the hourly cleanup (`TaskScheduleService`).
 */
/** One seeded magic link: whose, what became of it, how long ago it was asked for, and whether the cleanup retired it. */
interface MagicLinkUserSeed {
	readonly email: string;
	readonly outcome: MagicLinkSeedOutcome;
	readonly minutesAgo: number;
	readonly retired: boolean;
}

const MAGIC_LINK_SEEDS: readonly MagicLinkUserSeed[] = [
	{ email: PLATFORM_ACCOUNTS.customer.email, outcome: "open", minutesAgo: 3, retired: false },
	{ email: DEMO_CUSTOMERS.alice.email, outcome: "used", minutesAgo: 40, retired: false },
	{ email: DEMO_CUSTOMERS.henry.email, outcome: "spent", minutesAgo: 6, retired: false },
	{ email: DEMO_CUSTOMERS.carol.email, outcome: "expired", minutesAgo: 90, retired: false },
	{ email: DEMO_CUSTOMERS.alice.email, outcome: "expired", minutesAgo: 600, retired: true },
];

/** Minutes after expiry the hourly cleanup retired a seeded link. */
const MAGIC_LINK_RETIRED_AFTER_MINUTES = 60;
const MS_PER_MINUTE = 60_000;

/**
 * Magic links in every state the flow produces (@kit/magic-link's seed builder fills the columns as the running code
 * would): `open` (one typo so far), `used`, `spent` by five wrong codes, `expired`, and `retired` by the hourly cleanup.
 * Each code is a real bcrypt hash of a random code nobody knows (these links were "emailed").
 */
export async function createMagicLinkTokens(users: User[]): Promise<void> {
	const tokenCrypto = new CryptoService(new TypedConfigService(getApiConfig()));
	const activeUsers = users.filter((u) => u.isActive);
	const now: number = Date.now();

	for (const [index, seed] of MAGIC_LINK_SEEDS.entries()) {
		const user = activeUsers.find((u) => u.email === seed.email);
		if (!user) continue;
		const codeHash: string = await tokenCrypto.hash(tokenCrypto.generateNumericCode(MAGIC_LINK_CODE_LENGTH));
		const row = magicLinkSeedRow({ key: `${seed.email}-${String(index)}`, userId: user.id, outcome: seed.outcome, minutesAgo: seed.minutesAgo, codeHash }, now);
		await prisma.magicLinkToken.create({
			data: {
				...row,
				isDeleted: seed.retired,
				deletedAt: seed.retired ? row.expiresAt + MAGIC_LINK_RETIRED_AFTER_MINUTES * MS_PER_MINUTE : null,
			},
		});
	}
}

export async function createPasswordResetTokens(users: User[]): Promise<void> {
	const tokenCrypto = new CryptoService(new TypedConfigService(getApiConfig()));
	const lifetimeMs: number = PASSWORD_RESET_LINK_TTL_HOURS * MS_PER_HOUR;
	const activeUsers = users.filter((u) => u.isActive);

	for (const seed of RESET_TOKEN_SEEDS) {
		const user = activeUsers.find((u) => u.email === seed.email);
		if (!user) continue;
		const rawToken: string = tokenCrypto.generateRandomToken();
		const issuedAt: number = seed.state === "pending" ? Date.now() - MS_PER_HOUR / 4 : daysAgo(2);
		await prisma.passwordResetToken.create({
			data: {
				userId: user.id,
				token: await tokenCrypto.hash(rawToken),
				tokenDigest: tokenCrypto.hashTokenDigest(rawToken),
				expiresAt: issuedAt + lifetimeMs,
				usedAt: seed.state === "used" ? issuedAt + lifetimeMs / 2 : null,
				isDeleted: seed.state === "retired",
				deletedAt: seed.state === "retired" ? issuedAt + lifetimeMs + RESET_TOKEN_CLEANUP_GRACE_MS : null,
				createdAt: issuedAt,
				updatedAt: issuedAt,
			},
		});
	}
}
