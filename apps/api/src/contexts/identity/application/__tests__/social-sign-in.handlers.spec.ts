import { tokenDigest } from "@kit/encryption";
import type { SocialProfile, SocialProvider } from "@kit/social-sign-in";
import { epochMs, type SocialStartResponse } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import type { ActorContext } from "../../../../platform/application/actor-context";
import {
	InvalidCredentialsError,
	SocialIdentityAlreadyLinkedError,
	SocialIdentityNotFoundError,
	SocialIdentityNotLinkedError,
	SocialLinkDuringImpersonationError,
	SocialProviderUnavailableError,
	SocialReturnUrlInvalidError,
	SocialSignInInvalidError,
} from "../../domain/errors/identity.errors";
import { EmailAddress } from "../../domain/value-objects/email-address.value-object";
import { LockoutState, MAX_FAILED_SIGN_IN_ATTEMPTS } from "../../domain/value-objects/lockout-state.value-object";
import { CompleteSocialLinkCommand } from "../commands/complete-social-link/complete-social-link.command";
import { CompleteSocialLinkHandler } from "../commands/complete-social-link/complete-social-link.handler";
import { CompleteSocialSignInCommand, type SocialSignInResult } from "../commands/complete-social-sign-in/complete-social-sign-in.command";
import { CompleteSocialSignInHandler } from "../commands/complete-social-sign-in/complete-social-sign-in.handler";
import { PurgeStaleSocialSignInAttemptsCommand } from "../commands/purge-stale-social-sign-in-attempts/purge-stale-social-sign-in-attempts.command";
import {
	PurgeStaleSocialSignInAttemptsHandler,
	SOCIAL_ATTEMPT_RETENTION_MS,
} from "../commands/purge-stale-social-sign-in-attempts/purge-stale-social-sign-in-attempts.handler";
import { StartSocialSignInCommand, type SocialStartPurpose } from "../commands/start-social-sign-in/start-social-sign-in.command";
import { StartSocialSignInHandler } from "../commands/start-social-sign-in/start-social-sign-in.handler";
import { UnlinkSocialIdentityCommand } from "../commands/unlink-social-identity/unlink-social-identity.command";
import { SOCIAL_IDENTITY_UNLINKED_RESPONSE, UnlinkSocialIdentityHandler } from "../commands/unlink-social-identity/unlink-social-identity.handler";
import type { SocialAuthorizationParams, SocialCodeParams, SocialSignInPort } from "../ports/social-sign-in.port";
import { SocialAttemptConsumption } from "../services/social-attempt-consumption";
import { MfaLoginCompletion } from "../services/mfa-login-completion";
import { SocialIdentitiesApplicationService } from "../services/social-identities.application-service";
import { SocialReturnUrls } from "../services/social-return-urls";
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
	userActor,
} from "./fakes/identity.fakes";

const USER_ID = "user-1";
const EMAIL = "jane@example.com";
const WEB_CALLBACK = "https://web.test/auth/social/callback";
const PHONE_CALLBACK = "starter://auth/social/callback";
const DEVICE = { device: TEST_DEVICE, ipAddress: "198.51.100.7", userAgent: "Firefox" };

/** A provider whose code → profile answers the test scripts. */
class FakeSocialSignIn implements SocialSignInPort {
	public readonly configured: SocialProvider[] = ["GOOGLE", "GITHUB"];
	public readonly profiles = new Map<string, SocialProfile>();
	public readonly exchanges: SocialCodeParams[] = [];

	public configuredProviders(): readonly SocialProvider[] {
		return this.configured;
	}

	public authorizationUrl(provider: SocialProvider, params: SocialAuthorizationParams): string {
		if (!this.configured.includes(provider)) {
			throw new SocialProviderUnavailableError(provider);
		}
		return `https://idp.test/${provider}?state=${params.state}&nonce=${params.nonce}&challenge=${params.codeChallenge}`;
	}

	public profile(_provider: SocialProvider, params: SocialCodeParams): Promise<SocialProfile | null> {
		this.exchanges.push(params);
		return Promise.resolve(this.profiles.get(params.code) ?? null);
	}
}

/** Google's verified profile for `jane@example.com` (subject `g-1`), with `overrides`. */
function googleProfile(overrides: Partial<SocialProfile> = {}): SocialProfile {
	return { provider: "GOOGLE", subject: "g-1", email: EMAIL, emailVerified: true, name: "Jane Doe", pictureUrl: null, ...overrides };
}

let store: InMemoryIdentityStore;
let clock: FixedClock;
let flow: RecordingFlowSubject;
let harness: SignInHarness;
let social: FakeSocialSignIn;
let returnUrls: SocialReturnUrls;
let ids: SequentialIds;

beforeEach(() => {
	store = new InMemoryIdentityStore();
	clock = new FixedClock();
	flow = new RecordingFlowSubject();
	harness = signInHarness(store, clock);
	social = new FakeSocialSignIn();
	returnUrls = new SocialReturnUrls({
		clientAppUrl: (clientType: string | undefined): string => (clientType === "admin" ? "https://admin.test" : "https://web.test"),
		mobileSchemes: ["starter"],
	});
	ids = new SequentialIds("id");
	store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL) }));
});

/** A started sign-in: its response and the `state` the provider will echo (read from the authorization URL). */
async function start(
	intent: SocialStartPurpose = { purpose: "SIGN_IN" },
	options: { readonly provider?: SocialProvider; readonly clientType?: string; readonly returnUrl?: string; readonly actor?: ActorContext } = {},
): Promise<SocialStartResponse & { readonly state: string }> {
	const handler = new StartSocialSignInHandler(store.uow, social, returnUrls, ids, clock);
	const response = await handler.execute(
		new StartSocialSignInCommand(options.actor ?? anonymousActor(), {
			provider: options.provider ?? "GOOGLE",
			intent,
			clientType: options.clientType ?? "web",
			returnUrl: options.returnUrl,
		}),
	);
	return { ...response, state: new URL(response.authorizationUrl).searchParams.get("state") ?? "" };
}

function consumption(): SocialAttemptConsumption {
	return new SocialAttemptConsumption(store.uow, social);
}

function complete(
	proof: { readonly state: string; readonly code: string; readonly binding: string },
	clientType = "web",
	grants: FixedGrants = harness.grants,
): Promise<SocialSignInResult> {
	const handler = new CompleteSocialSignInHandler(store.uow, ids, grants, flow, clock, consumption(), harness.gate, harness.secondFactor);
	return handler.execute(new CompleteSocialSignInCommand(anonymousActor(), { proof, clientType, device: DEVICE }));
}

function completeLink(
	proof: { readonly state: string; readonly code: string; readonly binding: string },
	actor: ActorContext = userActor(USER_ID),
): ReturnType<CompleteSocialLinkHandler["execute"]> {
	return new CompleteSocialLinkHandler(store.uow, ids, clock, consumption()).execute(new CompleteSocialLinkCommand(actor, { userId: USER_ID, proof }));
}

describe("StartSocialSignInHandler", () => {
	it("stores the attempt with only the digests of the state and binding, and answers the provider's URL", async () => {
		const started = await start();

		const attempt = store.socialAttempts.rows.get("id-1");
		expect(attempt).toMatchObject({
			provider: "GOOGLE",
			purpose: "SIGN_IN",
			userId: null,
			returnUrl: WEB_CALLBACK,
			stateDigest: tokenDigest(started.state),
			bindingDigest: tokenDigest(started.binding),
		});
		expect(JSON.stringify(attempt)).not.toContain(started.binding);
		expect(started.authorizationUrl).toContain(`nonce=${attempt?.nonce ?? ""}`);
	});

	it("returns the admin app to its own page, and a phone to its allowed deep link only", async () => {
		await start({ purpose: "SIGN_IN" }, { clientType: "admin", returnUrl: "https://evil.example/steal" });
		expect(store.socialAttempts.rows.get("id-1")?.returnUrl).toBe("https://admin.test/auth/social/callback");
		await start({ purpose: "SIGN_IN" }, { clientType: "mobile", returnUrl: PHONE_CALLBACK });
		expect(store.socialAttempts.rows.get("id-2")?.returnUrl).toBe(PHONE_CALLBACK);
		await expect(start({ purpose: "SIGN_IN" }, { clientType: "mobile", returnUrl: "https://evil.example/auth/social/callback" })).rejects.toBeInstanceOf(
			SocialReturnUrlInvalidError,
		);
	});

	it("refuses an unconfigured provider before storing anything, and a link while impersonating", async () => {
		await expect(start({ purpose: "SIGN_IN" }, { provider: "APPLE" })).rejects.toBeInstanceOf(SocialProviderUnavailableError);
		await expect(start({ purpose: "LINK", userId: USER_ID }, { actor: userActor(USER_ID, { impersonatorUserId: "admin-1" }) })).rejects.toBeInstanceOf(
			SocialLinkDuringImpersonationError,
		);
		expect(store.socialAttempts.rows.size).toBe(0);
		await start({ purpose: "LINK", userId: USER_ID }, { actor: userActor(USER_ID) });
		expect(store.socialAttempts.rows.get("id-1")).toMatchObject({ purpose: "LINK", userId: USER_ID });
	});
});

describe("CompleteSocialSignInHandler", () => {
	it("signs a linked identity in once: a SOCIAL session, the lockout cleared, the identity refreshed", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), lockout: LockoutState.of(2, null) }));
		store.socialIdentities.rows.set("identity-1", {
			id: "identity-1",
			userId: USER_ID,
			provider: "GOOGLE",
			subject: "g-1",
			email: null,
			emailVerified: false,
			displayName: null,
			linkedAt: NOW,
			lastSignInAt: null,
		});
		social.profiles.set("code-1", googleProfile());
		const { state, binding } = await start();

		await expect(complete({ state, code: "code-1", binding })).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
		expect(store.sessions.rows.get("session-1")).toMatchObject({ userId: USER_ID, signInMethod: "SOCIAL" });
		expect(store.accounts.rows.get(USER_ID)?.lockout.failedAttempts).toBe(0);
		expect(store.socialIdentities.rows.get("identity-1")).toMatchObject({ email: EMAIL, emailVerified: true, displayName: "Jane Doe", lastSignInAt: NOW });
		expect(social.exchanges.at(0)).toMatchObject({ code: "code-1", codeVerifier: store.socialAttempts.rows.get("id-1")?.codeVerifier });
		expect(flow.identified).toEqual([USER_ID]);
		await expect(complete({ state, code: "code-1", binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
	});

	it("links automatically the first time when both sides verified the same email (A2)", async () => {
		social.profiles.set("code-1", googleProfile({ email: "Jane@Example.com" }));
		const { state, binding } = await start();

		await expect(complete({ state, code: "code-1", binding })).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
		expect([...store.socialIdentities.rows.values()]).toEqual([expect.objectContaining({ userId: USER_ID, provider: "GOOGLE", subject: "g-1", lastSignInAt: NOW })]);
	});

	it("uses the link another request made a moment earlier", async () => {
		social.profiles.set("code-1", googleProfile());
		store.socialIdentities.raceOnNextAdd = {
			id: "winner",
			userId: USER_ID,
			provider: "GOOGLE",
			subject: "g-1",
			email: EMAIL,
			emailVerified: true,
			displayName: null,
			linkedAt: NOW,
			lastSignInAt: null,
		};
		const { state, binding } = await start();

		await expect(complete({ state, code: "code-1", binding })).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
		expect([...store.socialIdentities.rows.keys()]).toEqual(["winner"]);
	});

	it.each([
		["the provider did not verify the email", googleProfile({ emailVerified: false })],
		["the provider sent no email", googleProfile({ email: null })],
		["the provider's email is not an address", googleProfile({ email: "not an email" })],
		["no account has the email", googleProfile({ email: "someone@example.com" })],
	])("tells the person to link first when %s", async (_case: string, profile: SocialProfile) => {
		social.profiles.set("code-1", profile);
		const { state, binding } = await start();

		await expect(complete({ state, code: "code-1", binding })).rejects.toThrow(new SocialIdentityNotLinkedError("Google"));
		expect(store.socialIdentities.rows.size).toBe(0);
	});

	it("does not link to an account whose own email is unverified", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), emailVerifiedAt: null }));
		social.profiles.set("code-1", googleProfile());
		const { state, binding } = await start();

		await expect(complete({ state, code: "code-1", binding })).rejects.toBeInstanceOf(SocialIdentityNotLinkedError);
	});

	it("refuses an unknown state, another page's binding, a refused code, and a sign-in started as a link", async () => {
		social.profiles.set("code-1", googleProfile());
		const { state, binding } = await start();
		await expect(complete({ state: "f".repeat(64), code: "code-1", binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
		await expect(complete({ state, code: "code-1", binding: "e".repeat(64) })).rejects.toBeInstanceOf(SocialSignInInvalidError);
		const refused = await start();
		await expect(complete({ state: refused.state, code: "unknown-code", binding: refused.binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
		const link = await start({ purpose: "LINK", userId: USER_ID }, { actor: userActor(USER_ID) });
		await expect(complete({ state: link.state, code: "code-1", binding: link.binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
	});

	it("refuses a locked, inactive or deleted account with the same answer", async () => {
		store.socialIdentities.rows.set("identity-1", {
			id: "identity-1",
			userId: USER_ID,
			provider: "GOOGLE",
			subject: "g-1",
			email: EMAIL,
			emailVerified: true,
			displayName: null,
			linkedAt: NOW,
			lastSignInAt: null,
		});
		social.profiles.set("code-1", googleProfile());
		for (const account of [
			accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), lockout: LockoutState.of(MAX_FAILED_SIGN_IN_ATTEMPTS, epochMs(NOW + 60_000)) }),
			accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), isActive: false }),
		]) {
			store.accounts.seed(account);
			const { state, binding } = await start();
			await expect(complete({ state, code: "code-1", binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
		}
		store.accounts.rows.delete(USER_ID);
		const { state, binding } = await start();
		await expect(complete({ state, code: "code-1", binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
	});

	it("asks an account with two-factor for its second factor, remembering the first factor was social", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), twoFactorEnabled: true, lockout: LockoutState.of(2, null) }));
		social.profiles.set("code-1", googleProfile());
		const { state, binding } = await start();

		await expect(complete({ state, code: "code-1", binding })).resolves.toMatchObject({ requiresTwoFactor: true, tempToken: "challenge-ref" });
		expect(harness.tokens.signedChallengeRefs.at(-1)).toMatchObject({ sub: USER_ID, purpose: "LOGIN", firstFactor: "SOCIAL" });
		expect(store.accounts.rows.get(USER_ID)?.lockout.failedAttempts).toBe(2);
	});

	it("signs in a caller that names no client type, with and without a second factor", async () => {
		social.profiles.set("code-1", googleProfile());
		const handler = new CompleteSocialSignInHandler(store.uow, ids, harness.grants, flow, clock, consumption(), harness.gate, harness.secondFactor);
		const completeUntyped = async (): Promise<SocialSignInResult> => {
			const { state, binding } = await start();
			return handler.execute(new CompleteSocialSignInCommand(anonymousActor(), { proof: { state, code: "code-1", binding }, clientType: undefined, device: DEVICE }));
		};

		await expect(completeUntyped()).resolves.toMatchObject({ accessToken: `access:${USER_ID}:session-1:full` });
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), twoFactorEnabled: true }));
		await expect(completeUntyped()).resolves.toMatchObject({ requiresTwoFactor: true });
		expect(harness.tokens.signedChallengeRefs.at(-1)).toMatchObject({ clientType: null, firstFactor: "SOCIAL" });
	});

	it("keeps the admin panel's gate", async () => {
		social.profiles.set("code-1", googleProfile());
		const { state, binding } = await start({ purpose: "SIGN_IN" }, { clientType: "admin" });

		await expect(complete({ state, code: "code-1", binding }, "admin")).rejects.toBeInstanceOf(InvalidCredentialsError);
	});
});

describe("MfaLoginCompletion after a social sign-in", () => {
	it("records SOCIAL_PASSKEY when the challenge followed a social sign-in", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), twoFactorEnabled: true }));
		harness.tokens.challengeRefs.set("ref", {
			userId: USER_ID,
			challengeId: "c-1",
			purpose: "LOGIN",
			firstFactor: "SOCIAL",
			clientType: "web",
			deviceInfo: "Firefox",
			ipAddress: null,
		});
		const completion = new MfaLoginCompletion(store.uow, harness.tokens, clock, harness.gate);

		await completion.continueLogin(anonymousActor(), await completion.verifyLoginRef("ref"), "passkey", { device: TEST_DEVICE, ipAddress: null, userAgent: "Firefox" });

		expect(store.sessions.rows.get("session-1")).toMatchObject({ signInMethod: "SOCIAL_PASSKEY" });
	});
});

describe("CompleteSocialLinkHandler", () => {
	it("links the provider account to the caller and answers the link", async () => {
		social.profiles.set("code-1", googleProfile({ email: "other@gmail.com", emailVerified: false }));
		const { state, binding } = await start({ purpose: "LINK", userId: USER_ID }, { actor: userActor(USER_ID) });

		await expect(completeLink({ state, code: "code-1", binding })).resolves.toEqual({
			id: "id-2",
			provider: "GOOGLE",
			email: "other@gmail.com",
			displayName: "Jane Doe",
			linkedAt: NOW,
			lastSignInAt: null,
		});
		expect(store.socialIdentities.rows.get("id-2")).toMatchObject({ userId: USER_ID, subject: "g-1" });
	});

	it("refuses a provider account that is already linked, and a link attempt of another account", async () => {
		store.socialIdentities.rows.set("taken", {
			id: "taken",
			userId: "user-2",
			provider: "GOOGLE",
			subject: "g-1",
			email: null,
			emailVerified: false,
			displayName: null,
			linkedAt: NOW,
			lastSignInAt: null,
		});
		social.profiles.set("code-1", googleProfile());
		const mine = await start({ purpose: "LINK", userId: USER_ID }, { actor: userActor(USER_ID) });
		await expect(completeLink({ state: mine.state, code: "code-1", binding: mine.binding })).rejects.toThrow(new SocialIdentityAlreadyLinkedError("Google"));
		const theirs = await start({ purpose: "LINK", userId: "user-2" }, { actor: userActor("user-2") });
		await expect(completeLink({ state: theirs.state, code: "code-1", binding: theirs.binding })).rejects.toBeInstanceOf(SocialSignInInvalidError);
	});

	it("refuses while impersonating, before touching the attempt", async () => {
		const { state, binding } = await start({ purpose: "LINK", userId: USER_ID }, { actor: userActor(USER_ID) });

		await expect(completeLink({ state, code: "code-1", binding }, userActor(USER_ID, { impersonatorUserId: "admin-1" }))).rejects.toBeInstanceOf(
			SocialLinkDuringImpersonationError,
		);
		expect(store.socialAttempts.rows.get("id-1")?.usedAt).toBeNull();
	});
});

describe("UnlinkSocialIdentityHandler and the identities service", () => {
	beforeEach(() => {
		store.socialIdentities.rows.set("identity-1", {
			id: "identity-1",
			userId: USER_ID,
			provider: "GITHUB",
			subject: "42",
			email: null,
			emailVerified: false,
			displayName: "jane",
			linkedAt: NOW,
			lastSignInAt: NOW,
		});
	});

	function unlink(identityId: string, actor: ActorContext = userActor(USER_ID)): ReturnType<UnlinkSocialIdentityHandler["execute"]> {
		return new UnlinkSocialIdentityHandler(store.uow, clock).execute(new UnlinkSocialIdentityCommand(actor, { userId: USER_ID, identityId }));
	}

	it("lists the providers on offer and the caller's links, then unlinks one", async () => {
		const service = new SocialIdentitiesApplicationService(store.uow, social);
		expect(service.providers()).toEqual({ providers: ["GOOGLE", "GITHUB"] });
		await expect(service.list(userActor(USER_ID), USER_ID)).resolves.toEqual({
			identities: [{ id: "identity-1", provider: "GITHUB", email: null, displayName: "jane", linkedAt: NOW, lastSignInAt: NOW }],
		});

		await expect(unlink("identity-1")).resolves.toEqual(SOCIAL_IDENTITY_UNLINKED_RESPONSE);
		expect(store.socialIdentities.unlinked.get("identity-1")).toBe(NOW);
		await expect(service.list(userActor(USER_ID), USER_ID)).resolves.toEqual({ identities: [] });
	});

	it("answers 404 for an id that is not one of the caller's, and refuses while impersonating", async () => {
		await expect(unlink("nope")).rejects.toBeInstanceOf(SocialIdentityNotFoundError);
		await expect(unlink("identity-1", userActor(USER_ID, { impersonatorUserId: "admin-1" }))).rejects.toBeInstanceOf(SocialLinkDuringImpersonationError);
	});
});

describe("PurgeStaleSocialSignInAttemptsHandler", () => {
	it("retires attempts a day after use or expiry", async () => {
		await start();
		const handler = new PurgeStaleSocialSignInAttemptsHandler(store.uow, clock);
		const purge = (): Promise<number> => handler.execute(new PurgeStaleSocialSignInAttemptsCommand(anonymousActor(), { reason: "test" }));

		await expect(purge()).resolves.toBe(0);
		clock.advance(SOCIAL_ATTEMPT_RETENTION_MS + 15 * 60_000);
		await expect(purge()).resolves.toBe(1);
		expect(store.socialAttempts.rows.size).toBe(0);
	});
});
