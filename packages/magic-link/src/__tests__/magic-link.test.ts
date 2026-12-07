import { tokenDigest } from "@kit/encryption";
import { BcryptPasswordHasher } from "@kit/password";
import { describe, expect, it } from "vitest";

import {
	CorruptMagicLinkError,
	DEFAULT_MAGIC_LINK_TTL_MS,
	MAGIC_LINK_CODE_LENGTH,
	MAGIC_LINK_TOKEN_POLICIES,
	MagicLink,
	MagicLinkCodeSchema,
	MagicLinkIssuer,
	MagicLinkTokenSchema,
	magicLinkSeedRow,
	MAX_MAGIC_LINK_CODE_ATTEMPTS,
	type MagicLinkSeedOutcome,
	type MagicLinkState,
} from "../index";

/** The cheapest bcrypt cost: these tests check the flow, not the hash's strength. */
const TEST_BCRYPT_ROUNDS = 4;
const NOW = 1_800_000_000_000;
const MINUTE_MS = 60_000;

const STATE: MagicLinkState = {
	id: "link-1",
	userId: "user-1",
	tokenDigest: "a".repeat(64),
	codeHash: "$2b$04$hash",
	expiresAt: NOW + DEFAULT_MAGIC_LINK_TTL_MS,
	usedAt: null,
	failedCodeAttempts: 0,
};

describe("MagicLink", () => {
	it("issues an unused link that works up to and including its expiry", () => {
		const link = MagicLink.issue({ id: "link-1", userId: "user-1", tokenDigest: "d", codeHash: "h" }, NOW);
		expect(link.snapshot).toStrictEqual({
			id: "link-1",
			userId: "user-1",
			tokenDigest: "d",
			codeHash: "h",
			expiresAt: NOW + DEFAULT_MAGIC_LINK_TTL_MS,
			usedAt: null,
			failedCodeAttempts: 0,
		});
		expect(link.id).toBe("link-1");
		expect(link.userId).toBe("user-1");
		expect(link.isUsableAt(NOW + DEFAULT_MAGIC_LINK_TTL_MS)).toBe(true);
		expect(link.isUsableAt(NOW + DEFAULT_MAGIC_LINK_TTL_MS + 1)).toBe(false);
		expect(MagicLink.issue({ id: "l", userId: "u", tokenDigest: "d", codeHash: "h" }, NOW, MINUTE_MS).snapshot.expiresAt).toBe(NOW + MINUTE_MS);
	});

	it("is consumed once: a second consumption, an expired link and a spent link are refused", () => {
		const link = MagicLink.rehydrate(STATE);
		expect(link.tryConsume(NOW)).toBe(true);
		expect(link.snapshot.usedAt).toBe(NOW);
		expect(link.tryConsume(NOW)).toBe(false);
		expect(MagicLink.rehydrate(STATE).tryConsume(STATE.expiresAt + 1)).toBe(false);
		const spent = MagicLink.rehydrate({ ...STATE, failedCodeAttempts: MAX_MAGIC_LINK_CODE_ATTEMPTS });
		expect(spent.tryConsume(NOW)).toBe(false);
		expect(spent.snapshot.usedAt).toBeNull();
	});

	it("is spent by the fifth wrong code", () => {
		expect(MagicLink.isSpentBy(MAX_MAGIC_LINK_CODE_ATTEMPTS - 1)).toBe(false);
		expect(MagicLink.isSpentBy(MAX_MAGIC_LINK_CODE_ATTEMPTS)).toBe(true);
	});

	it.each([{ tokenDigest: "" }, { codeHash: "" }])("refuses to rehydrate a row without a secret digest (%o)", (missing) => {
		expect(() => MagicLink.rehydrate({ ...STATE, ...missing })).toThrow(new CorruptMagicLinkError("link-1"));
		expect(new CorruptMagicLinkError("link-1")).toMatchObject({ name: "CorruptMagicLinkError", linkId: "link-1" });
	});
});

describe("MagicLinkIssuer", () => {
	const issuer = new MagicLinkIssuer(new BcryptPasswordHasher(TEST_BCRYPT_ROUNDS));

	it("makes a 64-hex token stored only as its digest, and a six-digit code stored only as a hash", async () => {
		const secrets = await issuer.secrets();
		const { token, code } = secrets;
		expect(MagicLinkTokenSchema.parse(token)).toBe(token);
		expect(code).toMatch(new RegExp(`^\\d{${String(MAGIC_LINK_CODE_LENGTH)}}$`));
		expect(secrets.tokenDigest).toBe(tokenDigest(token));
		expect(issuer.digestOf(token)).toBe(secrets.tokenDigest);
		expect(secrets.codeHash).not.toContain(code);
		const link = issuer.linkFor(secrets, { id: "link-1", userId: "user-1" }, NOW);
		expect(link.snapshot).toMatchObject({ id: "link-1", userId: "user-1", tokenDigest: secrets.tokenDigest, codeHash: secrets.codeHash, expiresAt: NOW + issuer.ttlMs });
		await expect(issuer.codeMatches(link, code)).resolves.toBe(true);
		await expect(issuer.codeMatches(link, code === "000000" ? "111111" : "000000")).resolves.toBe(false);
	});

	it("uses the lifetime it was given", async () => {
		const shortLived = new MagicLinkIssuer(new BcryptPasswordHasher(TEST_BCRYPT_ROUNDS), MINUTE_MS);
		expect(shortLived.ttlMs).toBe(MINUTE_MS);
		expect(issuer.ttlMs).toBe(DEFAULT_MAGIC_LINK_TTL_MS);
		expect(shortLived.linkFor(await shortLived.secrets(), { id: "l", userId: "u" }, NOW).snapshot.expiresAt).toBe(NOW + MINUTE_MS);
	});
});

describe("contracts", () => {
	it("accepts a 64-hex token and refuses anything else", () => {
		expect(MagicLinkTokenSchema.safeParse(` ${"ab".repeat(32)} `).data).toBe("ab".repeat(32));
		expect(MagicLinkTokenSchema.safeParse("AB".repeat(32)).success).toBe(false);
		expect(MagicLinkTokenSchema.safeParse("ab".repeat(31)).success).toBe(false);
	});

	it("accepts six digits, spaces removed, and refuses anything else", () => {
		expect(MagicLinkCodeSchema.parse("048 213")).toBe("048213");
		expect(MagicLinkCodeSchema.safeParse("04821").success).toBe(false);
		expect(MagicLinkCodeSchema.safeParse("04821a").success).toBe(false);
	});
});

describe("security and seed", () => {
	it("declares the own-row policy", () => {
		expect(MAGIC_LINK_TOKEN_POLICIES).toStrictEqual([{ name: "magic_link_tokens_own", rule: "ownerOrSystem", column: "userId" }]);
	});

	const SEEDS: readonly { readonly outcome: MagicLinkSeedOutcome; readonly minutesAgo: number; readonly opened: boolean; readonly failedCodeAttempts: number }[] = [
		{ outcome: "open", minutesAgo: 5, opened: false, failedCodeAttempts: 1 },
		{ outcome: "used", minutesAgo: 5, opened: true, failedCodeAttempts: 0 },
		{ outcome: "expired", minutesAgo: 60, opened: false, failedCodeAttempts: 0 },
		{ outcome: "spent", minutesAgo: 5, opened: false, failedCodeAttempts: MAX_MAGIC_LINK_CODE_ATTEMPTS },
		// Used or spent long ago: the link aged past its lifetime after the fact, which is a true story.
		{ outcome: "used", minutesAgo: 40, opened: true, failedCodeAttempts: 0 },
		{ outcome: "spent", minutesAgo: 600, opened: false, failedCodeAttempts: MAX_MAGIC_LINK_CODE_ATTEMPTS },
	];

	it.each(SEEDS)("fills every column of a seeded $outcome link", ({ outcome, minutesAgo, opened, failedCodeAttempts }) => {
		const createdAt = NOW - minutesAgo * MINUTE_MS;
		const usedAt = opened ? createdAt + 2 * MINUTE_MS : null;
		const row = magicLinkSeedRow({ key: `k-${outcome}`, userId: "user-1", outcome, minutesAgo, codeHash: "hash" }, NOW);
		expect(row).toStrictEqual({
			userId: "user-1",
			tokenDigest: tokenDigest(`seed-magic-link:k-${outcome}`),
			codeHash: "hash",
			expiresAt: createdAt + DEFAULT_MAGIC_LINK_TTL_MS,
			usedAt,
			failedCodeAttempts,
			createdAt,
			updatedAt: usedAt ?? createdAt,
		});
	});

	it.each([
		{ outcome: "expired", minutesAgo: 5 },
		{ outcome: "open", minutesAgo: 60 },
		// Opened two minutes after a request made one minute ago: after `now`.
		{ outcome: "used", minutesAgo: 1 },
	] satisfies { outcome: MagicLinkSeedOutcome; minutesAgo: number }[])("refuses a $outcome link requested $minutesAgo minutes ago", ({ outcome, minutesAgo }) => {
		expect(() => magicLinkSeedRow({ key: "k", userId: "u", outcome, minutesAgo, codeHash: "h" }, NOW)).toThrow(RangeError);
	});
});
