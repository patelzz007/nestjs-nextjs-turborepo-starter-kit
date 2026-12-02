import type { UserPermissions } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { InvalidCredentialsError, LoginVerificationSessionInvalidError, MerchantAccessRequiredError } from "../../../domain/errors/identity.errors";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import type { SessionDeviceContext } from "../../../domain/value-objects/session-device.value-object";
import { NoSessionLocations, signInHarness, type SignInHarness } from "../../__tests__/fakes/identity-sign-in.fakes";
import { FixedClock, FixedGrants, InMemoryIdentityStore, TEST_DEVICE, TEST_SETTINGS, accountState, anonymousActor } from "../../__tests__/fakes/identity.fakes";
import type { IdentitySettings } from "../../ports/identity-settings.port";
import { deviceKeyOf } from "../login-verification.gate";
import type { PendingLoginContext } from "../pending-sign-in";
import { RegistrationSignInApplicationService } from "../registration-sign-in.application-service";
import { SessionIssuer, type SessionSignIn } from "../session-issuer";

const USER_ID = "user-1";
const EMAIL = "jane@example.com";
const DEVICE: SessionDeviceContext = { device: TEST_DEVICE, ipAddress: "198.51.100.7", userAgent: "Firefox" };
const SIGN_IN: SessionSignIn = { device: DEVICE, signInMethod: "PASSWORD" };

let store: InMemoryIdentityStore;
let clock: FixedClock;

beforeEach(() => {
	store = new InMemoryIdentityStore();
	clock = new FixedClock();
	store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL) }));
});

/** The sign-in collaborators with the given grants and settings. */
function harness(
	permissions: UserPermissions = { roles: [], permissions: [] },
	settings: IdentitySettings = TEST_SETTINGS,
): SignInHarness & { readonly issuer: SessionIssuer } {
	const base = signInHarness(store, clock, settings);
	const issuer = new SessionIssuer(
		store.uow,
		new FixedGrants(permissions),
		base.merchantAccess,
		base.tokens,
		base.crypto,
		base.ids,
		new NoSessionLocations(),
		base.sessionCache,
		settings,
		clock,
	);
	return { ...base, issuer };
}

describe("SessionIssuer.issue", () => {
	it("refuses an account that cannot sign in", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), isActive: false }));

		await expect(harness().issuer.issue(anonymousActor(), USER_ID, "web", SIGN_IN)).rejects.toBeInstanceOf(InvalidCredentialsError);
		await expect(harness().issuer.issue(anonymousActor(), "nobody", "web", SIGN_IN)).rejects.toBeInstanceOf(InvalidCredentialsError);
	});

	it("refuses an account banned between the lookup and the session write", async () => {
		const banning = new FixedGrants();
		banning.getUserPermissionDetails = (): Promise<UserPermissions> => {
			store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), isActive: false }));
			return Promise.resolve({ roles: [], permissions: [] });
		};
		const base = signInHarness(store, clock);
		const issuer = new SessionIssuer(
			store.uow,
			banning,
			base.merchantAccess,
			base.tokens,
			base.crypto,
			base.ids,
			new NoSessionLocations(),
			base.sessionCache,
			TEST_SETTINGS,
			clock,
		);

		await expect(issuer.issue(anonymousActor(), USER_ID, "web", SIGN_IN)).rejects.toBeInstanceOf(InvalidCredentialsError);
		expect(store.sessions.rows.size).toBe(0);
	});

	it("names the merchant portal's business on a merchant sign-in, and signs in on the web when no app is named", async () => {
		const { issuer, merchantAccess } = harness();
		merchantAccess.access.set(USER_ID, { tenantSlug: "brew", hasPendingTeamInvite: false });

		await expect(issuer.issue(anonymousActor(), USER_ID, "merchant", SIGN_IN)).resolves.toMatchObject({ user: { id: USER_ID } });
		await expect(issuer.issue(anonymousActor(), USER_ID, undefined, SIGN_IN)).resolves.toMatchObject({ user: { id: USER_ID } });
	});

	it("lets platform staff who manage businesses and invited staff into the merchant portal, and nobody else", async () => {
		const staff = harness({ roles: [], permissions: [{ id: "p-1", action: "UPDATE", resource: "MERCHANT_ORG", description: null, group: null }] });
		await expect(staff.issuer.issue(anonymousActor(), USER_ID, "merchant", SIGN_IN)).resolves.toMatchObject({ user: { id: USER_ID } });

		const invited = harness();
		invited.merchantAccess.access.set(USER_ID, { tenantSlug: null, hasPendingTeamInvite: true });
		await expect(invited.issuer.issue(anonymousActor(), USER_ID, "merchant", SIGN_IN)).resolves.toMatchObject({ user: { id: USER_ID } });

		const outsider = harness({ roles: [], permissions: [{ id: "p-2", action: "READ", resource: "MERCHANT_ORG", description: null, group: null }] });
		await expect(outsider.issuer.issue(anonymousActor(), USER_ID, "merchant", SIGN_IN)).rejects.toBeInstanceOf(MerchantAccessRequiredError);
	});

	it("issues a restricted session to an unverified account, naming the business on a merchant sign-in", async () => {
		store.accounts.seed(accountState({ id: USER_ID, email: EmailAddress.of(EMAIL), emailVerifiedAt: null }));
		const { issuer, merchantAccess } = harness();
		merchantAccess.access.set(USER_ID, { tenantSlug: "brew", hasPendingTeamInvite: false });

		await expect(issuer.issue(anonymousActor(), USER_ID, "merchant", SIGN_IN)).resolves.toMatchObject({
			requiresEnrollment: true,
			enrollmentReason: "email_verification",
			tenantSlug: "brew",
		});
		const web = await issuer.issue(anonymousActor(), USER_ID, "web", SIGN_IN);
		expect(web).toMatchObject({ requiresEnrollment: true });
		expect(Object.keys(web)).not.toContain("tenantSlug");
	});
});

describe("LoginVerificationGate.continueLogin", () => {
	const context: PendingLoginContext = { userId: USER_ID, clientType: "web", deviceInfo: "Firefox", ipAddress: "198.51.100.7", signInMethod: "PASSWORD", device: DEVICE };

	it("emails a code on a device it has not seen in new-device mode, and signs in on a recognized one or after a recent verification", async () => {
		const { gate, verifications } = harness(undefined, { ...TEST_SETTINGS, loginVerificationMode: "new-device" });

		await expect(gate.continueLogin(anonymousActor(), context)).resolves.toMatchObject({ requiresVerification: true });
		expect(store.emails.kinds()).toEqual(["login_verification"]);

		verifications.recognized.add(`${USER_ID}:Firefox`);
		await expect(gate.continueLogin(anonymousActor(), context)).resolves.toMatchObject({ user: { id: USER_ID } });

		verifications.recognized.clear();
		verifications.recentlyVerified.add(USER_ID);
		await expect(gate.continueLogin(anonymousActor(), context)).resolves.toMatchObject({ user: { id: USER_ID } });
	});

	it("always asks in always mode, even with no app, device or address named, and still answers when the email is refused", async () => {
		const { gate, verifications } = harness(undefined, { ...TEST_SETTINGS, loginVerificationMode: "always" });
		store.emails.loginVerificationRefusal = { ok: false, reason: "undeliverable" };

		await expect(gate.continueLogin(anonymousActor(), { ...context, clientType: null, deviceInfo: null, ipAddress: null })).resolves.toMatchObject({
			requiresVerification: true,
		});
		expect([...verifications.challenges.values()].map((record) => [record.clientType, record.deviceInfo])).toEqual([[null, null]]);
	});

	it("never asks a load-test user, and refuses a code for an account that is gone", async () => {
		const { gate } = harness(undefined, { ...TEST_SETTINGS, loginVerificationMode: "always" });

		await expect(gate.continueLogin(anonymousActor(), { ...context, isLoadTestUser: true })).resolves.toMatchObject({ user: { id: USER_ID } });
		await expect(gate.continueLogin(anonymousActor(), { ...context, clientType: null, isLoadTestUser: true })).resolves.toMatchObject({ user: { id: USER_ID } });
		await expect(gate.continueLogin(anonymousActor(), { ...context, userId: "nobody" })).rejects.toBeInstanceOf(LoginVerificationSessionInvalidError);
	});

	it("keys a device by its User-Agent, and one that sent none as an unknown device", () => {
		expect(deviceKeyOf("Firefox")).toBe("Firefox");
		expect(deviceKeyOf(null)).toBe("unknown-device");
	});
});

describe("RegistrationSignInApplicationService", () => {
	it("signs a just-registered team member in through the login-verification gate", async () => {
		const { gate } = harness();

		const signedIn = await new RegistrationSignInApplicationService(gate).signInNewAccount(anonymousActor(), { userId: USER_ID, clientType: "web", device: DEVICE });

		expect(signedIn).toMatchObject({ user: { id: USER_ID } });
		expect([...store.sessions.rows.values()].map((session) => session.signInMethod)).toEqual(["TEAM_INVITE_REGISTRATION"]);
	});
});
