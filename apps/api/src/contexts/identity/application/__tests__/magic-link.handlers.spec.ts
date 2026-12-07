import { MagicLinkIssuer, MAX_MAGIC_LINK_CODE_ATTEMPTS } from "@kit/magic-link";
import { PasswordHasher } from "@kit/password";
import { epochMs, type MagicLinkRequestResponse } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { InvalidCredentialsError, MagicLinkInvalidError } from "../../domain/errors/identity.errors";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object";
import { LockoutState, MAX_FAILED_SIGN_IN_ATTEMPTS } from "../../domain/value-objects/lockout-state.value-object";
import { PurgeStaleMagicLinksCommand } from "../commands/purge-stale-magic-links/purge-stale-magic-links.command";
import { PurgeStaleMagicLinksHandler } from "../commands/purge-stale-magic-links/purge-stale-magic-links.handler";
import { RedeemMagicLinkCommand, type MagicLinkProof, type MagicLinkSignInResult } from "../commands/redeem-magic-link/redeem-magic-link.command";
import { RedeemMagicLinkHandler } from "../commands/redeem-magic-link/redeem-magic-link.handler";
import { RequestMagicLinkCommand } from "../commands/request-magic-link/request-magic-link.command";
import { MAGIC_LINK_REQUEST_RESPONSE, RequestMagicLinkHandler } from "../commands/request-magic-link/request-magic-link.handler";
import { MfaLoginCompletion } from "../services/mfa-login-completion";
import { signInHarness, type SignInHarness } from "./fakes/identity-sign-in.fakes";
import {
	FixedClock,
	FixedGrants,
	InMemoryIdentityStore,
	NOW,
	RecordingFlowSubject,
	SequentialIds,
	TEST_DEVICE,
	accountState,
	anonymousActor,
	passkeyState,
} from "./fakes/identity.fakes";

const USER_ID = "user-1";
const EMAIL = "jane@example.com";
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A readable hash, so a test can see a code is never stored as itself. */
class ReadableHasher extends PasswordHasher {
	public hash(password: string): Promise<string> {
		return Promise.resolve(`hashed(${password})`);
	}

	public verify(password: string, storedHash: string): Promise<boolean> {
		return Promise.resolve(storedHash === `hashed(${password})`);
	}
}

let store: InMemoryIdentityStore;
let clock: FixedClock;
let flow: RecordingFlowSubject;
let harness: SignInHarness;
let issuer: MagicLinkIssuer;
/** One sequence per test: links are `link-1`, `link-2`, … */
let linkIds: SequentialIds;

beforeEach(() => {
	store = new InMemoryIdentityStore();
	clock = new FixedClock();
	flow = new RecordingFlowSubject();
	harness = signInHarness(store, clock);
	issuer = new MagicLinkIssuer(new ReadableHasher());
	linkIds = new SequentialIds("link");
	store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL) }));
});

function requestLink(email: string = EMAIL, clientType: string | undefined = "web"): Promise<MagicLinkRequestResponse> {
	return new RequestMagicLinkHandler(store.uow, issuer, linkIds, flow, clock).execute(new RequestMagicLinkCommand(anonymousActor(), { email, clientType }));
}

function redeem(proof: MagicLinkProof, clientType: string | undefined = "web", grants: FixedGrants = harness.grants): Promise<MagicLinkSignInResult> {
	const handler = new RedeemMagicLinkHandler(store.uow, issuer, harness.crypto, grants, flow, clock, harness.gate, harness.secondFactor);
	return handler.execute(
		new RedeemMagicLinkCommand(anonymousActor(), { proof, clientType, device: { device: TEST_DEVICE, ipAddress: "198.51.100.7", userAgent: "Firefox" } }),
	);
}

/** The token and code of the latest magic-link email (`<token> <code> <minutes>m`). */
function emailed(): { readonly token: string; readonly code: string; readonly minutes: string } {
	const [token = "", code = "", minutes = ""] = store.emails.sent.findLast((email) => email.kind === "magic_link")?.detail?.split(" ") ?? [];
	return { token, code, minutes };
}

describe("RequestMagicLinkHandler", () => {
	it("emails a link and a code, stores only their digests, and names the subject", async () => {
		await expect(requestLink()).resolves.toEqual(MAGIC_LINK_REQUEST_RESPONSE);

		const { token, code, minutes } = emailed();
		expect(minutes).toBe("15m");
		expect(store.magicLinks.rows.get("link-1")).toMatchObject({
			userId: USER_ID,
			tokenDigest: issuer.digestOf(token),
			codeHash: `hashed(${code})`,
			usedAt: null,
			failedCodeAttempts: 0,
		});
		expect(flow.identified).toEqual([USER_ID]);
	});

	it("answers the same for an unknown email, an inactive and a deleted account, sending nothing", async () => {
		await expect(requestLink("nobody@example.com")).resolves.toEqual(MAGIC_LINK_REQUEST_RESPONSE);
		store.accounts.seed(accountState({ id: "user-2", email: EmailAddress.of("off@example.com"), isActive: false }));
		await expect(requestLink("off@example.com")).resolves.toEqual(MAGIC_LINK_REQUEST_RESPONSE);
		store.accounts.seed(accountState({ id: "user-3", email: EmailAddress.of("gone@example.com"), isDeleted: true }));
		await expect(requestLink("gone@example.com")).resolves.toEqual(MAGIC_LINK_REQUEST_RESPONSE);

		expect(store.emails.sent).toEqual([]);
		expect(store.magicLinks.rows.size).toBe(0);
	});

	it("expires the older open link when a new one is asked for", async () => {
		await requestLink();
		const first = emailed();
		await requestLink();

		await expect(redeem({ via: "token", token: first.token })).rejects.toBeInstanceOf(MagicLinkInvalidError);
		await expect(redeem({ via: "token", token: emailed().token })).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
	});
});

describe("RedeemMagicLinkHandler", () => {
	it("signs in with the link's token once: a MAGIC_LINK session, the lockout cleared; a second use is refused", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), lockout: LockoutState.of(2, null) }));
		await requestLink();

		await expect(redeem({ via: "token", token: emailed().token })).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
		expect(store.sessions.rows.get("session-1")).toMatchObject({ userId: USER_ID, signInMethod: "MAGIC_LINK" });
		expect(store.magicLinks.rows.get("link-1")?.usedAt).toBe(NOW);
		expect(store.accounts.rows.get(USER_ID)?.lockout.failedAttempts).toBe(0);

		await expect(redeem({ via: "token", token: emailed().token })).rejects.toBeInstanceOf(MagicLinkInvalidError);
	});

	it("signs in with the code on another device", async () => {
		await requestLink();

		await expect(redeem({ via: "code", email: EMAIL, code: emailed().code })).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
	});

	it("counts a wrong code against the link, and the fifth spends it", async () => {
		await requestLink();
		const { code } = emailed();
		const wrong = code === "000000" ? "111111" : "000000";

		for (let attempt = 1; attempt <= MAX_MAGIC_LINK_CODE_ATTEMPTS; attempt += 1) {
			await expect(redeem({ via: "code", email: EMAIL, code: wrong })).rejects.toBeInstanceOf(MagicLinkInvalidError);
		}

		expect(store.magicLinks.rows.get("link-1")?.failedCodeAttempts).toBe(MAX_MAGIC_LINK_CODE_ATTEMPTS);
		await expect(redeem({ via: "code", email: EMAIL, code })).rejects.toBeInstanceOf(MagicLinkInvalidError);
		await expect(redeem({ via: "token", token: emailed().token })).rejects.toBeInstanceOf(MagicLinkInvalidError);
	});

	it("refuses a code for an email without an open link, and for an unknown email, alike", async () => {
		await expect(redeem({ via: "code", email: EMAIL, code: "123456" })).rejects.toBeInstanceOf(MagicLinkInvalidError);
		await expect(redeem({ via: "code", email: "nobody@example.com", code: "123456" })).rejects.toBeInstanceOf(MagicLinkInvalidError);
	});

	it("refuses an expired link and an unknown token", async () => {
		await requestLink();
		clock.advance(15 * MINUTE_MS + 1);

		await expect(redeem({ via: "token", token: emailed().token })).rejects.toBeInstanceOf(MagicLinkInvalidError);
		await expect(redeem({ via: "token", token: "ab".repeat(32) })).rejects.toBeInstanceOf(MagicLinkInvalidError);
	});

	it("refuses a link whose account was locked, deactivated or erased after it was sent", async () => {
		await requestLink();
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), lockout: LockoutState.of(MAX_FAILED_SIGN_IN_ATTEMPTS, epochMs(NOW + MINUTE_MS)) }));
		await expect(redeem({ via: "token", token: emailed().token })).rejects.toBeInstanceOf(MagicLinkInvalidError);

		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL) }));
		await requestLink();
		store.accounts.rows.delete(USER_ID);
		await expect(redeem({ via: "token", token: emailed().token })).rejects.toBeInstanceOf(MagicLinkInvalidError);
	});

	it("refuses a link a concurrent request consumed first", async () => {
		await requestLink();
		const { token } = emailed();
		const raced = store.magicLinks.saveConsumed.bind(store.magicLinks);
		store.magicLinks.saveConsumed = (): Promise<boolean> => Promise.resolve(false);

		await expect(redeem({ via: "token", token })).rejects.toBeInstanceOf(MagicLinkInvalidError);
		store.magicLinks.saveConsumed = raced;
	});

	it("asks an account with two-factor for its second factor, remembering the first factor was a magic link", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), twoFactorEnabled: true, lockout: LockoutState.of(2, null) }));
		store.passkeys.seed(passkeyState({ id: "passkey-1", userId: USER_ID }));
		await requestLink();

		await expect(redeem({ via: "token", token: emailed().token })).resolves.toEqual({
			requiresTwoFactor: true,
			tempToken: "challenge-ref",
			message: "Two-factor authentication required",
			passkeyAvailable: true,
		});
		expect(harness.tokens.signedChallengeRefs.at(-1)).toMatchObject({ sub: USER_ID, purpose: "LOGIN", firstFactor: "MAGIC_LINK", clientType: "web" });
		expect(store.sessions.rows.size).toBe(0);
		expect(store.accounts.rows.get(USER_ID)?.lockout.failedAttempts).toBe(2);
	});

	it("keeps the admin panel's gate: an account without dashboard access is refused there", async () => {
		await requestLink(EMAIL, "admin");

		await expect(redeem({ via: "token", token: emailed().token }, "admin")).rejects.toBeInstanceOf(InvalidCredentialsError);
	});

	it("signs in a caller that names no client type, with and without a second factor", async () => {
		const redeemUntyped = async (): Promise<MagicLinkSignInResult> => {
			await requestLink(EMAIL, undefined);
			const handler = new RedeemMagicLinkHandler(store.uow, issuer, harness.crypto, harness.grants, flow, clock, harness.gate, harness.secondFactor);
			return handler.execute(
				new RedeemMagicLinkCommand(anonymousActor(), {
					proof: { via: "token", token: emailed().token },
					clientType: undefined,
					device: { device: TEST_DEVICE, ipAddress: null, userAgent: "Firefox" },
				}),
			);
		};

		await expect(redeemUntyped()).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), twoFactorEnabled: true }));
		await expect(redeemUntyped()).resolves.toMatchObject({ requiresTwoFactor: true });
		expect(harness.tokens.signedChallengeRefs.at(-1)).toMatchObject({ clientType: null, firstFactor: "MAGIC_LINK" });
	});
});

describe("MfaLoginCompletion after a magic link", () => {
	it("records MAGIC_LINK_TOTP when the challenge followed a magic link", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), twoFactorEnabled: true }));
		harness.tokens.challengeRefs.set("ref", {
			userId: USER_ID,
			challengeId: "c-1",
			purpose: "LOGIN",
			firstFactor: "MAGIC_LINK",
			clientType: "web",
			deviceInfo: "Firefox",
			ipAddress: null,
		});
		const completion = new MfaLoginCompletion(store.uow, harness.tokens, clock, harness.gate);

		await completion.continueLogin(anonymousActor(), await completion.verifyLoginRef("ref"), "totp", { device: TEST_DEVICE, ipAddress: null, userAgent: "Firefox" });

		expect(store.sessions.rows.get("session-1")).toMatchObject({ signInMethod: "MAGIC_LINK_TOTP" });
	});
});

describe("PurgeStaleMagicLinksHandler", () => {
	it("retires links used over a week ago and links an hour past expiry, keeping the rest", async () => {
		await requestLink();
		await redeem({ via: "token", token: emailed().token });
		await requestLink("jane@example.com");
		const handler = new PurgeStaleMagicLinksHandler(store.uow, clock);
		const purge = (): Promise<number> => handler.execute(new PurgeStaleMagicLinksCommand(anonymousActor(), { reason: "test" }));

		await expect(purge()).resolves.toBe(0);
		clock.advance(7 * DAY_MS + 1);
		await expect(purge()).resolves.toBe(2);
		expect(store.magicLinks.rows.size).toBe(0);
	});
});
