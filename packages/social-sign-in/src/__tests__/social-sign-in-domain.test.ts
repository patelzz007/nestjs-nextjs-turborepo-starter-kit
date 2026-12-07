import { tokenDigest } from "@kit/encryption";
import { describe, expect, it } from "vitest";

import {
	CorruptSocialSignInAttemptError,
	DEFAULT_SOCIAL_SIGN_IN_TTL_MS,
	mayLinkByEmail,
	pkceChallengeOf,
	pkcePair,
	SOCIAL_IDENTITY_POLICIES,
	SOCIAL_PROVIDERS,
	SOCIAL_SIGN_IN_ATTEMPT_POLICIES,
	SocialBindingSchema,
	SocialIdentity,
	socialIdentitySeedRow,
	SocialProviderReturnSchema,
	SocialSignInAttempt,
	socialSignInAttemptSeedRow,
	socialSignInSecrets,
	type SocialIdentitySeed,
	type SocialProfile,
	type SocialSignInAttemptSeed,
	type SocialSignInAttemptState,
} from "../index";

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const DAY = 86_400_000;

const PROFILE: SocialProfile = { provider: "GOOGLE", subject: "g-1", email: "Ada@Example.com", emailVerified: true, name: "Ada", pictureUrl: "https://p/1" };

/** A started sign-in attempt with fresh secrets, and those secrets. */
function started(overrides: Partial<Pick<SocialSignInAttemptState, "purpose" | "userId">> = {}): {
	readonly attempt: SocialSignInAttempt;
	readonly binding: string;
} {
	const secrets = socialSignInSecrets();
	const attempt = SocialSignInAttempt.start(
		{
			id: "a1",
			provider: "GITHUB",
			purpose: overrides.purpose ?? "SIGN_IN",
			userId: overrides.userId ?? null,
			stateDigest: secrets.stateDigest,
			bindingDigest: secrets.bindingDigest,
			codeVerifier: secrets.codeVerifier,
			nonce: secrets.nonce,
			returnUrl: "https://app/auth/social/callback",
		},
		NOW,
	);
	return { attempt, binding: secrets.binding };
}

describe("contracts", () => {
	it("lists the five providers in button order and reads a provider's return", () => {
		expect(SOCIAL_PROVIDERS).toEqual(["GOOGLE", "APPLE", "MICROSOFT", "GITHUB", "FACEBOOK"]);
		const state = "a".repeat(64);
		expect(SocialProviderReturnSchema.parse({ state, code: "c" })).toEqual({ state, code: "c" });
		expect(SocialProviderReturnSchema.parse({ state, error: "access_denied" })).toEqual({ state, error: "access_denied" });
		expect(SocialBindingSchema.safeParse("A".repeat(64)).success).toBe(false);
		expect(SocialBindingSchema.safeParse("a".repeat(63)).success).toBe(false);
	});
});

describe("pkce", () => {
	it("makes a 43-character verifier and its S256 challenge (RFC 7636 appendix B)", () => {
		const { verifier, challenge } = pkcePair();
		expect(verifier).toMatch(/^[\w-]{43}$/u);
		expect(challenge).toBe(pkceChallengeOf(verifier));
		expect(pkceChallengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});
});

describe("socialSignInSecrets", () => {
	it("makes distinct 256-bit secrets and stores only the digests of the two that leave the server", () => {
		const secrets = socialSignInSecrets();
		expect(secrets.state).toMatch(/^[0-9a-f]{64}$/u);
		expect(secrets.binding).not.toBe(secrets.state);
		expect(secrets.stateDigest).toBe(tokenDigest(secrets.state));
		expect(secrets.bindingDigest).toBe(tokenDigest(secrets.binding));
		expect(secrets.codeChallenge).toBe(pkceChallengeOf(secrets.codeVerifier));
		expect(secrets.nonce).toMatch(/^[0-9a-f]{64}$/u);
	});
});

describe("SocialSignInAttempt", () => {
	it("starts unused for ten minutes and is consumed once, by the page holding the binding", () => {
		const { attempt, binding } = started();
		expect(attempt.id).toBe("a1");
		expect(attempt.snapshot.expiresAt).toBe(NOW + DEFAULT_SOCIAL_SIGN_IN_TTL_MS);
		expect(attempt.isUsableAt(NOW + DEFAULT_SOCIAL_SIGN_IN_TTL_MS)).toBe(true);
		expect(attempt.isUsableAt(NOW + DEFAULT_SOCIAL_SIGN_IN_TTL_MS + 1)).toBe(false);
		expect(attempt.isBoundTo("f".repeat(64))).toBe(false);
		expect(attempt.tryConsume("f".repeat(64), NOW)).toBe(false);
		expect(attempt.snapshot.usedAt).toBeNull();
		expect(attempt.tryConsume(binding, NOW + 1)).toBe(true);
		expect(attempt.snapshot.usedAt).toBe(NOW + 1);
		expect(attempt.tryConsume(binding, NOW + 2)).toBe(false);
	});

	it("refuses an expired attempt even with the right binding", () => {
		const { attempt, binding } = started();
		expect(attempt.tryConsume(binding, NOW + DEFAULT_SOCIAL_SIGN_IN_TTL_MS + 1)).toBe(false);
	});

	it("keeps a LINK attempt's account and rehydrates a stored one", () => {
		const { attempt } = started({ purpose: "LINK", userId: "u1" });
		expect(SocialSignInAttempt.rehydrate(attempt.snapshot).snapshot).toEqual(attempt.snapshot);
		expect(attempt.snapshot.userId).toBe("u1");
	});

	it("refuses rows that break an invariant", () => {
		const { attempt } = started();
		expect(() => SocialSignInAttempt.rehydrate({ ...attempt.snapshot, stateDigest: "" })).toThrow(CorruptSocialSignInAttemptError);
		expect(() => SocialSignInAttempt.rehydrate({ ...attempt.snapshot, bindingDigest: "" })).toThrow("a secret is missing");
		expect(() => SocialSignInAttempt.rehydrate({ ...attempt.snapshot, codeVerifier: "" })).toThrow("a secret is missing");
		expect(() => SocialSignInAttempt.rehydrate({ ...attempt.snapshot, purpose: "LINK" })).toThrow("a LINK attempt has no account");
		expect(() => started({ userId: "u1" })).toThrow("a SIGN_IN attempt names an account");
	});
});

describe("SocialIdentity", () => {
	it("links a verified profile and refreshes it on each sign-in", () => {
		const identity = SocialIdentity.link({ id: "i1", userId: "u1", profile: PROFILE }, NOW);
		expect(identity.id).toBe("i1");
		expect(identity.userId).toBe("u1");
		expect(identity.snapshot).toEqual({
			id: "i1",
			userId: "u1",
			provider: "GOOGLE",
			subject: "g-1",
			email: "Ada@Example.com",
			emailVerified: true,
			displayName: "Ada",
			linkedAt: NOW,
			lastSignInAt: null,
		});
		identity.recordSignIn({ ...PROFILE, email: null, emailVerified: false, name: null }, NOW + 1);
		expect(identity.snapshot).toMatchObject({ email: null, emailVerified: false, displayName: null, lastSignInAt: NOW + 1, linkedAt: NOW });
		expect(SocialIdentity.rehydrate(identity.snapshot).snapshot).toEqual(identity.snapshot);
	});
});

describe("mayLinkByEmail (decision A2)", () => {
	const account = { email: "ada@example.com", emailVerified: true };

	it("links only when both sides verified the same address (case-insensitive)", () => {
		expect(mayLinkByEmail(PROFILE, account)).toBe(true);
	});

	it.each([
		["no account has the email", PROFILE, null],
		["the provider gave no email", { ...PROFILE, email: null }, account],
		["the provider did not verify it", { ...PROFILE, emailVerified: false }, account],
		["the account did not verify it", PROFILE, { ...account, emailVerified: false }],
		["the addresses differ", PROFILE, { ...account, email: "eve@example.com" }],
	])("refuses when %s", (_case: string, profile: SocialProfile, candidate: typeof account | null) => {
		expect(mayLinkByEmail(profile, candidate)).toBe(false);
	});
});

describe("security", () => {
	it("declares own rows for identities and system-only attempts", () => {
		expect(SOCIAL_IDENTITY_POLICIES).toEqual([{ name: "social_identities_own", rule: "ownerOrSystem", column: "userId" }]);
		expect(SOCIAL_SIGN_IN_ATTEMPT_POLICIES).toEqual([{ name: "social_sign_in_attempts_system", rule: "system" }]);
	});
});

describe("seed builders", () => {
	it("fills every identity column, linked-only or signed in", () => {
		const base: Omit<SocialIdentitySeed, "lastSignInDaysAgo"> = {
			userId: "u1",
			provider: "GITHUB",
			subject: "42",
			email: "a@b.c",
			emailVerified: true,
			displayName: "Ada",
			linkedDaysAgo: 10,
		};
		expect(socialIdentitySeedRow({ ...base, lastSignInDaysAgo: 2 }, NOW)).toEqual({
			userId: "u1",
			provider: "GITHUB",
			subject: "42",
			email: "a@b.c",
			emailVerified: true,
			displayName: "Ada",
			lastSignInAt: NOW - 2 * DAY,
			createdAt: NOW - 10 * DAY,
			updatedAt: NOW - 2 * DAY,
		});
		expect(socialIdentitySeedRow({ ...base, lastSignInDaysAgo: null }, NOW)).toMatchObject({ lastSignInAt: null, updatedAt: NOW - 10 * DAY });
		expect(() => socialIdentitySeedRow({ ...base, lastSignInDaysAgo: 11 }, NOW)).toThrow(RangeError);
	});

	it("fills every attempt column for each outcome and refuses contradicted stories", () => {
		const base: Omit<SocialSignInAttemptSeed, "outcome" | "minutesAgo"> = { key: "k", provider: "GOOGLE", purpose: "SIGN_IN", userId: null, returnUrl: "https://app/cb" };
		const open = socialSignInAttemptSeedRow({ ...base, outcome: "open", minutesAgo: 2 }, NOW);
		expect(open).toMatchObject({ provider: "GOOGLE", purpose: "SIGN_IN", userId: null, returnUrl: "https://app/cb", usedAt: null, createdAt: NOW - 2 * MINUTE });
		expect(open.stateDigest).toMatch(/^[0-9a-f]{64}$/u);
		expect(open.bindingDigest).not.toBe(open.stateDigest);
		expect(open.codeVerifier).toMatch(/^[\w-]{43}$/u);
		expect(open.nonce).toMatch(/^[0-9a-f]{64}$/u);
		expect(open.expiresAt).toBe(NOW - 2 * MINUTE + DEFAULT_SOCIAL_SIGN_IN_TTL_MS);
		const completed = socialSignInAttemptSeedRow({ ...base, purpose: "LINK", userId: "u1", outcome: "completed", minutesAgo: 3 }, NOW);
		expect(completed).toMatchObject({ purpose: "LINK", userId: "u1", usedAt: NOW - 2 * MINUTE, updatedAt: NOW - 2 * MINUTE });
		expect(socialSignInAttemptSeedRow({ ...base, outcome: "expired", minutesAgo: 30 }, NOW).usedAt).toBeNull();
		// Completed long ago: the attempt aged past its ten minutes after the fact, which is a true story.
		expect(socialSignInAttemptSeedRow({ ...base, outcome: "completed", minutesAgo: 120 }, NOW).usedAt).toBe(NOW - 119 * MINUTE);
		// Started now but "came back" a minute later: after `now`.
		expect(() => socialSignInAttemptSeedRow({ ...base, outcome: "completed", minutesAgo: 0 }, NOW)).toThrow("is completed but was started 0 minutes ago");
		expect(() => socialSignInAttemptSeedRow({ ...base, outcome: "open", minutesAgo: 30 }, NOW)).toThrow("is open but was started 30 minutes ago");
		expect(() => socialSignInAttemptSeedRow({ ...base, outcome: "expired", minutesAgo: 1 }, NOW)).toThrow(RangeError);
		expect(() => socialSignInAttemptSeedRow({ ...base, purpose: "LINK", outcome: "open", minutesAgo: 1 }, NOW)).toThrow("is LINK but has no account");
		expect(() => socialSignInAttemptSeedRow({ ...base, userId: "u1", outcome: "open", minutesAgo: 1 }, NOW)).toThrow("is SIGN_IN but names an account");
	});
});
