import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { fail, ok, stubApi } from "../../../../test/api-stub";
import { createTestRuntime, markerScreen, type RenderedApp, renderInApp } from "../../../../test/app-harness";
import { mobileLoginJson } from "../../../../test/fixtures";
import { FULL_ACCESS_TOKEN } from "../../../../test/jwt";
import { memorySecureStore } from "../../../../test/secure-store-memory";
import { pendingSocialBindings, SOCIAL_SIGN_IN_COPY } from "../../../contexts/identity/auth/use-social-sign-in";
import SocialCallbackScreen from "../../../app/auth/(forms)/social/callback";

const SCREENS = {
	"auth/social/callback": SocialCallbackScreen,
	"auth/sign-in": markerScreen("sign-in screen"),
	"auth/two-factor": markerScreen("two-factor screen"),
};

const STATE = "cd".repeat(32);
const BINDING = "ab".repeat(32);

interface CallbackView {
	readonly runtime: ReturnType<typeof createTestRuntime>;
	readonly app: RenderedApp;
}

/** Opens the callback deep link as the provider would, with `query`. */
async function openCallback(query: string): Promise<CallbackView> {
	const runtime = createTestRuntime({}, { status: "signedOut", reason: "none" });
	const app = await renderInApp(runtime, SCREENS, `/auth/social/callback?${query}`);
	return { runtime, app };
}

describe("Social sign-in callback screen", () => {
	it("finishes the sign-in once with the kept binding and stores the session", async () => {
		pendingSocialBindings.keep(STATE, BINDING);
		const api = stubApi({ "POST /auth/social/complete": ok(mobileLoginJson()) });
		const { runtime } = await openCallback(`state=${STATE}&code=code-1`);

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "signedIn", session: { scope: "full" } });
		});
		expect(memorySecureStore.peek("auth.accessToken")).toBe(JSON.stringify(FULL_ACCESS_TOKEN));
		expect(api.callsTo("POST /auth/social/complete")).toHaveLength(1);
		expect(api.callsTo("POST /auth/social/complete").at(0)?.body).toBe(JSON.stringify({ state: STATE, code: "code-1", binding: BINDING }));
	});

	it("opens the second factor when the account has one", async () => {
		pendingSocialBindings.keep(STATE, BINDING);
		stubApi({ "POST /auth/social/complete": ok({ requiresTwoFactor: true, tempToken: "challenge-1", message: "2FA required", passkeyAvailable: false }) });
		const { app } = await openCallback(`state=${STATE}&code=code-1`);

		expect(await screen.findByText("two-factor screen")).toBeOnTheScreen();
		expect(app.pathnameWithParams()).toBe("/auth/two-factor?tempToken=challenge-1&passkey=0");
	});

	it("says a sign-in from before the app restarted must start again, without calling the API", async () => {
		const api = stubApi({});
		await openCallback(`state=${STATE}&code=code-1`);

		expect(await screen.findByText(SOCIAL_SIGN_IN_COPY.restarted)).toBeOnTheScreen();
		expect(api.callsTo("POST /auth/social/complete")).toHaveLength(0);
	});

	it("says the person cancelled at the provider, and goes back to sign in", async () => {
		stubApi({});
		await openCallback(`state=${STATE}&error=access_denied`);

		expect(await screen.findByText(SOCIAL_SIGN_IN_COPY.cancelled)).toBeOnTheScreen();
		await fireEvent.press(screen.getByText(SOCIAL_SIGN_IN_COPY.backToSignIn));
		expect(await screen.findByText("sign-in screen")).toBeOnTheScreen();
	});

	it("shows the API's refusal and keeps the device signed out", async () => {
		pendingSocialBindings.keep(STATE, BINDING);
		stubApi({ "POST /auth/social/complete": fail(401, "UNAUTHORIZED", "This sign-in could not be completed") });
		const { runtime } = await openCallback(`state=${STATE}&code=code-1`);

		expect(await screen.findByRole("alert")).toBeOnTheScreen();
		expect(runtime.sessionStore.getState()).toEqual({ status: "signedOut", reason: "none" });
	});
});
