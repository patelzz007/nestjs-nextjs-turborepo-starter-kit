import { fireEvent, screen, waitFor } from "expo-router/testing-library";

import { fail, ok, stubApi } from "../../../../test/api-stub";
import { createTestRuntime, markerScreen, type RenderedApp, renderInApp } from "../../../../test/app-harness";
import { mobileLoginJson } from "../../../../test/fixtures";
import { FULL_ACCESS_TOKEN } from "../../../../test/jwt";
import { memorySecureStore } from "../../../../test/secure-store-memory";
import { MAGIC_LINK_COPY } from "../../../contexts/identity/auth/use-magic-link-sign-in";
import EmailLinkScreen from "../../../app/auth/(forms)/email-link";

const SCREENS = {
	"auth/email-link": EmailLinkScreen,
	"auth/sign-in": markerScreen("sign-in screen"),
	"auth/two-factor": markerScreen("two-factor screen"),
};

const EMAIL = "member@example.com";
const SENT = { message: "If an account with that email exists, a sign-in link has been sent." };

interface EmailLinkView {
	readonly runtime: ReturnType<typeof createTestRuntime>;
	readonly app: RenderedApp;
}

async function renderEmailLink(): Promise<EmailLinkView> {
	const runtime = createTestRuntime({}, { status: "signedOut", reason: "none" });
	const app = await renderInApp(runtime, SCREENS, "/auth/email-link");
	return { runtime, app };
}

async function requestCode(): Promise<void> {
	await fireEvent.changeText(screen.getByLabelText("Email"), EMAIL);
	await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.send }));
	await screen.findByLabelText(MAGIC_LINK_COPY.codeLabel);
}

describe("Email-code sign-in screen", () => {
	it("checks the email with the shared schema before calling the API", async () => {
		const api = stubApi({});
		await renderEmailLink();

		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.send }));

		expect(await screen.findByText("Invalid email address")).toBeOnTheScreen();
		expect(api.calls).toHaveLength(0);
	});

	it("asks for a code, then signs in with it and stores the session", async () => {
		const api = stubApi({ "POST /auth/magic-link": ok(SENT), "POST /auth/magic-link/redeem-code": ok(mobileLoginJson()) });
		const { runtime } = await renderEmailLink();

		await requestCode();
		expect(screen.getByText(MAGIC_LINK_COPY.codeDescription(EMAIL))).toBeOnTheScreen();
		await fireEvent.changeText(screen.getByLabelText(MAGIC_LINK_COPY.codeLabel), "048 213");
		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.signIn }));

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "signedIn", session: { scope: "full" } });
		});
		expect(memorySecureStore.peek("auth.accessToken")).toBe(JSON.stringify(FULL_ACCESS_TOKEN));
		expect(api.callsTo("POST /auth/magic-link").at(0)?.body).toBe(JSON.stringify({ email: EMAIL }));
		expect(api.callsTo("POST /auth/magic-link/redeem-code").at(0)?.body).toBe(JSON.stringify({ email: EMAIL, code: "048213" }));
	});

	it("waits for six digits, and opens the second factor when the account has one", async () => {
		const api = stubApi({
			"POST /auth/magic-link": ok(SENT),
			"POST /auth/magic-link/redeem-code": ok({ requiresTwoFactor: true, tempToken: "challenge-1", message: "2FA required", passkeyAvailable: true }),
		});
		const { app } = await renderEmailLink();
		await requestCode();

		await fireEvent.changeText(screen.getByLabelText(MAGIC_LINK_COPY.codeLabel), "123");
		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.signIn }));
		expect(api.callsTo("POST /auth/magic-link/redeem-code")).toHaveLength(0);

		await fireEvent.changeText(screen.getByLabelText(MAGIC_LINK_COPY.codeLabel), "123456");
		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.signIn }));

		expect(await screen.findByText("two-factor screen")).toBeOnTheScreen();
		expect(app.pathnameWithParams()).toBe("/auth/two-factor?tempToken=challenge-1&passkey=1");
	});

	it("shows a refused code and keeps the device signed out", async () => {
		stubApi({ "POST /auth/magic-link": ok(SENT), "POST /auth/magic-link/redeem-code": fail(401, "UNAUTHORIZED", "This sign-in link or code is invalid or has expired") });
		const { runtime } = await renderEmailLink();
		await requestCode();

		await fireEvent.changeText(screen.getByLabelText(MAGIC_LINK_COPY.codeLabel), "123456");
		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.signIn }));

		await screen.findByRole("alert");
		expect(runtime.sessionStore.getState()).toEqual({ status: "signedOut", reason: "none" });
	});

	it("shows a refused request, and goes back to the email or to the password", async () => {
		stubApi({ "POST /auth/magic-link": fail(429, "TOO_MANY_REQUESTS", "Too many requests") });
		await renderEmailLink();

		await fireEvent.changeText(screen.getByLabelText("Email"), EMAIL);
		await fireEvent.press(screen.getByRole("button", { name: MAGIC_LINK_COPY.send }));

		expect(await screen.findByRole("alert")).toBeOnTheScreen();
		await fireEvent.press(screen.getByText(MAGIC_LINK_COPY.backToSignIn));
		expect(await screen.findByText("sign-in screen")).toBeOnTheScreen();
	});

	it("starts over with a different email", async () => {
		stubApi({ "POST /auth/magic-link": ok(SENT) });
		await renderEmailLink();
		await requestCode();

		await fireEvent.press(screen.getByText(MAGIC_LINK_COPY.differentEmail));

		expect(await screen.findByRole("button", { name: MAGIC_LINK_COPY.send })).toBeOnTheScreen();
	});
});
