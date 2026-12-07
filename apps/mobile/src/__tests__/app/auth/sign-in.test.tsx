import { APP_VERSION_HEADER, CLIENT_TYPE_HEADER, DEVICE_MODEL_HEADER, DEVICE_NAME_HEADER } from "@workspace/shared";
import * as Linking from "expo-linking";
import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { fail, ok, stubApi } from "../../../../test/api-stub";
import { createTestRuntime, markerScreen, type RenderedApp, renderInApp } from "../../../../test/app-harness";
import { mobileLoginJson, userJson } from "../../../../test/fixtures";
import { FULL_ACCESS_TOKEN, REFRESH_TOKEN } from "../../../../test/jwt";
import { memorySecureStore } from "../../../../test/secure-store-memory";
import { MAGIC_LINK_COPY } from "../../../contexts/identity/auth/use-magic-link-sign-in";
import { UNEXPECTED_SIGN_IN_MESSAGE } from "../../../contexts/identity/auth/use-sign-in-step";
import type { SignedOutReason } from "../../../features/session/state";
import SignInScreen from "../../../app/auth/(forms)/sign-in";
import * as fakePasskey from "../../../../test/react-native-passkey-fake";
import { pendingSocialBindings, SOCIAL_SIGN_IN_COPY } from "../../../contexts/identity/auth/use-social-sign-in";

// The app's link scheme comes from app.config.ts, which Jest does not load (links are built on a fixed one), and the
// browser is not Jest's to open; expo-linking parses links against a dev server Jest has not got, so links read as URLs.
jest.mock("expo-linking", () => ({
	...jest.requireActual<object>("expo-linking"),
	createURL: (path: string): string => `starter://${path}`,
	openURL: jest.fn((): Promise<true> => Promise.resolve(true)),
	parse: jest.fn((url: string): { readonly queryParams: Readonly<Record<string, string>> } => ({ queryParams: Object.fromEntries(new URL(url).searchParams) })),
}));

beforeEach((): void => {
	jest.mocked(Linking.openURL).mockClear();
});

const SCREENS = {
	"auth/sign-in": SignInScreen,
	"auth/two-factor": markerScreen("two-factor screen"),
	"auth/verify-device": markerScreen("verify-device screen"),
	"auth/forgot-password": markerScreen("forgot-password screen"),
	"auth/sign-up": markerScreen("sign-up screen"),
	"auth/email-link": markerScreen("email-link screen"),
};

interface SignInView {
	readonly runtime: ReturnType<typeof createTestRuntime>;
	readonly app: RenderedApp;
}

async function renderSignIn(reason: SignedOutReason = "none"): Promise<SignInView> {
	const runtime = createTestRuntime({}, { status: "signedOut", reason });
	const app = await renderInApp(runtime, SCREENS, "/auth/sign-in");
	return { runtime, app };
}

async function fillAndSubmit(email: string, password: string): Promise<void> {
	await fireEvent.changeText(screen.getByLabelText("Email"), email);
	await fireEvent.changeText(screen.getByLabelText("Password"), password);
	await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));
}

describe("Sign in screen", () => {
	it("validates with the shared LoginSchema before calling the API", async () => {
		const api = stubApi({});
		await renderSignIn();

		await fireEvent.press(screen.getByRole("button", { name: "Sign in" }));

		expect(await screen.findByText("Invalid email address")).toBeOnTheScreen();
		expect(screen.getByText("Password is required")).toBeOnTheScreen();
		// Only the offered social providers are read on open; nothing is sent.
		expect(api.calls.filter((call): boolean => call.method !== "GET")).toHaveLength(0);
	});

	it("stores nothing and says sign-in could not be completed when the access token names no session scope", async () => {
		stubApi({ "POST /auth/login": ok(mobileLoginJson("not-a-jwt")) });
		const { runtime } = await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		expect(await screen.findByText(UNEXPECTED_SIGN_IN_MESSAGE)).toBeOnTheScreen();
		expect(runtime.sessionStore.getState()).toEqual({ status: "signedOut", reason: "none" });
		expect(memorySecureStore.peek("auth.accessToken")).toBeNull();
	});

	it("stores the body tokens and reports a full session when the login finishes", async () => {
		const api = stubApi({ "POST /auth/login": ok(mobileLoginJson()) });
		const { runtime } = await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "signedIn", session: { scope: "full" } });
		});
		expect(memorySecureStore.peek("auth.accessToken")).toBe(JSON.stringify(FULL_ACCESS_TOKEN));
		expect(memorySecureStore.peek("auth.refreshToken")).toBe(JSON.stringify(REFRESH_TOKEN));
		const [login] = api.callsTo("POST /auth/login");
		expect(login?.headers).toMatchObject({
			[CLIENT_TYPE_HEADER.toLowerCase()]: "mobile",
			[APP_VERSION_HEADER.toLowerCase()]: "1.0.0",
			[DEVICE_MODEL_HEADER.toLowerCase()]: "iPhone%2015%20Pro",
			[DEVICE_NAME_HEADER.toLowerCase()]: "Alex%E2%80%99s%20iPhone",
		});
		expect(login?.body).toBe(JSON.stringify({ email: "member@example.com", password: "Secret@123" }));
	});

	it("opens the two-factor step with the challenge token", async () => {
		stubApi({ "POST /auth/login": ok({ requiresTwoFactor: true, tempToken: "challenge-1", message: "2FA required", passkeyAvailable: false }) });
		const { app } = await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		expect(await screen.findByText("two-factor screen")).toBeOnTheScreen();
		// `passkey=0`: this account has no passkey to finish with (ADR 080).
		expect(app.pathnameWithParams()).toBe("/auth/two-factor?tempToken=challenge-1&passkey=0");
	});

	it("opens the email-code sign-in", async () => {
		const { app } = await renderSignIn();

		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.openFromSignIn }));

		expect(await screen.findByText("email-link screen")).toBeOnTheScreen();
		expect(app.pathname()).toBe("/auth/email-link");
	});

	it("opens the new-device verification step", async () => {
		stubApi({ "POST /auth/login": ok({ requiresVerification: true, verificationId: "verification-1", message: "Check your email" }) });
		const { app } = await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		expect(await screen.findByText("verify-device screen")).toBeOnTheScreen();
		expect(app.pathnameWithParams()).toBe("/auth/verify-device?verificationId=verification-1");
	});

	it("shows the API's refusal in friendly words and keeps the device signed out", async () => {
		stubApi({ "POST /auth/login": fail(401, "INVALID_CREDENTIALS", "Invalid credentials") });
		const { runtime } = await renderSignIn();

		await fillAndSubmit("member@example.com", "wrong");

		expect(await screen.findByText("Incorrect email or password. Please try again.")).toBeOnTheScreen();
		expect(runtime.sessionStore.getState()).toEqual({ status: "signedOut", reason: "none" });
		expect(memorySecureStore.peek("auth.accessToken")).toBeNull();
	});

	it("refuses a browser-shaped answer without tokens", async () => {
		stubApi({ "POST /auth/login": ok({ user: userJson() }) });
		await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		expect(await screen.findByText("Sign-in could not be completed on this device. Please try again.")).toBeOnTheScreen();
	});

	it("switches to the update screen state on a 426", async () => {
		stubApi({ "POST /auth/login": fail(426, "APP_VERSION_UNSUPPORTED", "Update the app", { reason: "below_minimum", minimumVersion: "2.0.0" }) });
		const { runtime } = await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "upgradeRequired", minimumVersion: "2.0.0" });
		});
	});

	it.each([
		["sessionExpired", "Your session has ended. Please sign in again."],
		["appLockReset", "The biometrics on this device changed, so the app lock was turned off. Sign in with your password to continue."],
		["passwordChanged", "Your password was changed and every device was signed out. Sign in with your new password."],
	] satisfies [SignedOutReason, string][])("explains why the device was signed out (%s)", async (reason, notice) => {
		stubApi({});
		await renderSignIn(reason);

		expect(screen.getByText(notice)).toBeOnTheScreen();
	});

	it("shows no notice on a first visit", async () => {
		stubApi({});
		await renderSignIn("none");

		expect(screen.queryByTestId("signed-out-notice")).toBeNull();
	});

	it("links to forgot password and sign up", async () => {
		stubApi({});
		await renderSignIn();

		await fireEvent.press(screen.getByRole("link", { name: "Forgot password?" }));
		expect(await screen.findByText("forgot-password screen")).toBeOnTheScreen();
	});

	it("links to sign up from the footer", async () => {
		stubApi({});
		await renderSignIn();

		expect(screen.getByText("Don't have an account?")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("link", { name: "Create one" }));
		expect(await screen.findByText("sign-up screen")).toBeOnTheScreen();
	});

	it("offers one-tap demo logins in a development build, filling the form and signing in as that account (ADR 042)", async () => {
		const api = stubApi({ "POST /auth/login": ok(mobileLoginJson()) });
		const { runtime } = await renderSignIn();

		expect(await screen.findByRole("header", { name: "Quick sign-in (development)" })).toBeOnTheScreen();
		for (const label of ["Super Admin", "Admin", "Manager", "KL Owner", "Melaka Owner", "KL Cashier", "Customer", "Bishen Patel"]) {
			expect(screen.getByRole("button", { name: `Sign in as ${label}` })).toBeOnTheScreen();
		}
		await fireEvent.press(screen.getByRole("button", { name: "Sign in as KL Owner" }));

		await waitFor(() => {
			expect(runtime.sessionStore.getState().status).toBe("signedIn");
		});
		expect(screen.getByLabelText("Email")).toHaveDisplayValue("brew.owner@kl-rewards.demo");
		const [login] = api.callsTo("POST /auth/login");
		expect(login?.body).toBe(JSON.stringify({ email: "brew.owner@kl-rewards.demo", password: "BrewOwner@123" }));
	});

	it("never logs the login response (it carries tokens)", async () => {
		const log = jest.spyOn(console, "log");
		stubApi({ "POST /auth/login": ok(mobileLoginJson()) });
		const { runtime } = await renderSignIn();

		await fillAndSubmit("member@example.com", "Secret@123");

		await waitFor(() => {
			expect(runtime.sessionStore.getState().status).toBe("signedIn");
		});
		expect(log).not.toHaveBeenCalled();
	});
});

describe("Sign in with a passkey (ADR 080)", () => {
	it("is offered only on a phone that can use passkeys", async () => {
		stubApi({});
		await renderSignIn();

		expect(screen.queryByRole("button", { name: "Sign in with a passkey" })).toBeNull();
	});

	it("signs in with the passkey the phone picks: options, the assertion, then the session", async () => {
		fakePasskey.supportPasskeys();
		fakePasskey.answerNextGet({ id: "Y3JlZA", rawId: "Y3JlZA", type: "public-key", response: { clientDataJSON: "Y2xpZW50", authenticatorData: "YXV0aA", signature: "c2ln" } });
		const api = stubApi({
			"POST /auth/login/passkey/options": ok({
				challengeId: "019b76da-a810-7000-8000-00000000c0de",
				options: { challenge: "Y2hhbGxlbmdl", rpId: "example.com", userVerification: "required" },
			}),
			"POST /auth/login/passkey": ok(mobileLoginJson()),
		});
		const { runtime } = await renderSignIn();

		await fireEvent.press(screen.getByRole("button", { name: "Sign in with a passkey" }));

		await waitFor(() => {
			expect(runtime.sessionStore.getState().status).toBe("signedIn");
		});
		expect(fakePasskey.requests()).toStrictEqual([{ kind: "get", request: { challenge: "Y2hhbGxlbmdl", rpId: "example.com", userVerification: "required" } }]);
		expect(api.callsTo("POST /auth/login/passkey").at(0)?.body).toBe(
			// The assertion as the shared schema parses it (its field order), the empty extension results filled in.
			JSON.stringify({
				challengeId: "019b76da-a810-7000-8000-00000000c0de",
				response: {
					id: "Y3JlZA",
					rawId: "Y3JlZA",
					response: { clientDataJSON: "Y2xpZW50", authenticatorData: "YXV0aA", signature: "c2ln" },
					clientExtensionResults: {},
					type: "public-key",
				},
			}),
		);
	});

	it("says so in plain words when the person closes the phone's prompt, and sends nothing", async () => {
		fakePasskey.supportPasskeys();
		fakePasskey.rejectNext({ error: "UserCancelled", message: "The user cancelled" });
		const api = stubApi({
			"POST /auth/login/passkey/options": ok({
				challengeId: "019b76da-a810-7000-8000-00000000c0de",
				options: { challenge: "Y2hhbGxlbmdl", rpId: "example.com", userVerification: "required" },
			}),
		});
		await renderSignIn();

		await fireEvent.press(screen.getByRole("button", { name: "Sign in with a passkey" }));

		expect(await screen.findByText("The passkey prompt was closed before it finished. Try again when you're ready.")).toBeOnTheScreen();
		expect(api.callsTo("POST /auth/login/passkey")).toHaveLength(0);
	});
});

describe("Sign in with a provider account (@kit/social-sign-in)", () => {
	const STATE = "cd".repeat(32);
	const BINDING = "ab".repeat(32);
	const AUTHORIZATION_URL = `https://idp.test/authorize?client_id=app&state=${STATE}`;

	it("offers no provider when the deployment configured none", async () => {
		stubApi({ "GET /auth/social/providers": ok({ providers: [] }) });
		await renderSignIn();

		expect(screen.queryByText(SOCIAL_SIGN_IN_COPY.continueWith("GOOGLE"))).toBeNull();
	});

	it("starts with the chosen provider, keeps the binding for the return, and opens the provider in the browser", async () => {
		const api = stubApi({
			"GET /auth/social/providers": ok({ providers: ["GOOGLE", "GITHUB"] }),
			"POST /auth/social/start": ok({ authorizationUrl: AUTHORIZATION_URL, binding: BINDING }),
		});
		await renderSignIn();

		await fireEvent.press(await screen.findByRole("button", { name: SOCIAL_SIGN_IN_COPY.continueWith("GITHUB") }));

		await waitFor(() => {
			expect(jest.mocked(Linking.openURL)).toHaveBeenCalledWith(AUTHORIZATION_URL);
		});
		expect(api.callsTo("POST /auth/social/start").at(0)?.body).toBe(JSON.stringify({ provider: "GITHUB", returnUrl: "starter://auth/social/callback" }));
		expect(pendingSocialBindings.take(STATE)).toBe(BINDING);
	});

	it("shows a refused start", async () => {
		stubApi({
			"GET /auth/social/providers": ok({ providers: ["GOOGLE"] }),
			"POST /auth/social/start": fail(400, "BAD_REQUEST", "This app's return address is not allowed"),
		});
		await renderSignIn();

		await fireEvent.press(await screen.findByRole("button", { name: SOCIAL_SIGN_IN_COPY.continueWith("GOOGLE") }));

		expect(await screen.findByRole("alert")).toBeOnTheScreen();
		expect(jest.mocked(Linking.openURL)).not.toHaveBeenCalled();
	});
});
