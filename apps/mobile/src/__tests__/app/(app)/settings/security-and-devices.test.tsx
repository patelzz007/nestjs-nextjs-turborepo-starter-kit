import { router } from "expo-router";
import { act, fireEvent, screen, waitFor, within } from "expo-router/testing-library";

import { dynamic, fail, held, ok, okPage, stubApi } from "../../../../../test/api-stub";
import { createTestRuntime, markerScreen, type RenderedApp, renderInApp } from "../../../../../test/app-harness";
import { sessionJson, twoFactorSetupJson, userJson } from "../../../../../test/fixtures";
import { testAccessToken } from "../../../../../test/jwt";
import { pullToRefresh } from "../../../../../test/pull-to-refresh";
import * as fakePasskey from "../../../../../test/react-native-passkey-fake";
import { memorySecureStore } from "../../../../../test/secure-store-memory";
import DevicesScreen from "../../../../app/(app)/settings/devices";
import SecurityScreen from "../../../../app/(app)/settings/security";
import TwoFactorSetupScreen from "../../../../app/(app)/settings/two-factor";
import { ROUTES } from "../../../../runtime/routes";
import AppTabsLayout from "../../../../app/(app)/_layout";
// The whole module: the router reads `unstable_settings` (Settings first in its stack) from it, as in the app.
import * as SettingsLayoutModule from "../../../../app/(app)/settings/_layout";

jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));

interface View {
	readonly runtime: ReturnType<typeof createTestRuntime>;
	readonly app: RenderedApp;
}

async function renderSignedIn(screens: Parameters<typeof renderInApp>[1], url: string): Promise<View> {
	const runtime = createTestRuntime({}, { status: "signedIn", session: { scope: "full" } });
	await runtime.tokenProvider.saveTokens({ accessToken: testAccessToken({}, "first"), refreshToken: "refresh-1" });
	const app = await renderInApp(runtime, screens, url);
	return { runtime, app };
}

const SECURITY_SCREENS = {
	"settings/security": SecurityScreen,
	"settings/two-factor": markerScreen("two-factor setup screen"),
	"settings/devices": markerScreen("devices screen"),
};

type Element = ReturnType<typeof screen.getByText>;

/** The Modal host `element` is drawn in: the one that hears Android's back button (`onRequestClose`). */
function modalAround(element: Element): Element {
	let node = element;
	while (node.parent !== null && !Object.hasOwn(node.props, "onRequestClose")) {
		node = node.parent;
	}
	return node;
}

function refreshAnswer(nonce: string): ReturnType<typeof ok> {
	return ok({ message: "Tokens refreshed successfully", tokenTransport: "body", accessToken: testAccessToken({}, nonce), refreshToken: `refresh-${nonce}` });
}

describe("Security (§10.10)", () => {
	it("changes the password with the shared schema; the API signs every device out, so this one leaves", async () => {
		const api = stubApi({ "GET /auth/me": ok(userJson()), "POST /auth/change-password": ok({ message: "Password changed successfully" }) });
		const { runtime } = await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.changeText(screen.getByLabelText("Current password"), "Old@Pass12");
		await fireEvent.changeText(screen.getByLabelText("New password"), "New@Pass34");
		await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "New@Pass34");
		await fireEvent.press(screen.getByRole("button", { name: "Change password" }));

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "signedOut", reason: "passwordChanged" });
		});
		expect(memorySecureStore.peek("auth.refreshToken")).toBeNull();
		expect(api.callsTo("POST /auth/change-password").at(0)?.body).toBe(
			JSON.stringify({ currentPassword: "Old@Pass12", newPassword: "New@Pass34", confirmPassword: "New@Pass34" }),
		);
	});

	it("validates the password change and shows a refusal", async () => {
		stubApi({ "GET /auth/me": ok(userJson()), "POST /auth/change-password": fail(400, "BAD_REQUEST", "Current password is incorrect") });
		const { runtime } = await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.changeText(screen.getByLabelText("Current password"), "Old@Pass12");
		await fireEvent.changeText(screen.getByLabelText("New password"), "New@Pass34");
		await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "Other@Pass56");
		await fireEvent.press(screen.getByRole("button", { name: "Change password" }));
		expect(await screen.findByText("Passwords do not match")).toBeOnTheScreen();

		await fireEvent.changeText(screen.getByLabelText("Confirm new password"), "New@Pass34");
		await fireEvent.press(screen.getByRole("button", { name: "Change password" }));
		expect(await screen.findByText("Current password is incorrect")).toBeOnTheScreen();
		expect(runtime.sessionStore.getState().status).toBe("signedIn");
	});

	it("offers to turn 2FA on when it is off", async () => {
		stubApi({ "GET /auth/me": ok(userJson({ twoFactorEnabled: false })) });
		const { app } = await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		expect(await screen.findByText("Off")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Turn on two-factor authentication" }));
		expect(await screen.findByText("two-factor setup screen")).toBeOnTheScreen();
		expect(app.pathnameWithParams()).toBe("/settings/two-factor?mode=setup");
	});

	it("counts several remaining backup codes in the plural, with no warning", async () => {
		stubApi({ "GET /auth/me": ok(userJson({ twoFactorEnabled: true })), "GET /auth/2fa/backup-codes/remaining": ok({ remaining: 8 }) });
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		expect(await screen.findByText("8 unused backup codes remaining.")).toBeOnTheScreen();
		expect(screen.queryByText(/backup codes? (is|are) left/u)).toBeNull();
	});

	it("shows 2FA on, the remaining backup codes, and generates new ones", async () => {
		stubApi({ "GET /auth/me": ok(userJson({ twoFactorEnabled: true })), "GET /auth/2fa/backup-codes/remaining": ok({ remaining: 1 }) });
		const { app } = await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		expect(await screen.findByText("1 unused backup code remaining.")).toBeOnTheScreen();
		expect(screen.getByText("On")).toBeOnTheScreen();
		expect(screen.getByText("Only 1 backup code is left. Generate new ones in Security settings.")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Generate new backup codes" }));
		expect(await screen.findByText("two-factor setup screen")).toBeOnTheScreen();
		expect(app.pathnameWithParams()).toBe("/settings/two-factor?mode=rotate");
	});

	it("opens the device list", async () => {
		stubApi({ "GET /auth/me": ok(userJson()) });
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");
		await fireEvent.press(screen.getByRole("button", { name: "Signed-in devices" }));
		expect(await screen.findByText("devices screen")).toBeOnTheScreen();
	});

	it("shows a load error for the 2FA status, and reads it again on Try again", async () => {
		const api = stubApi({ "GET /auth/me": fail(403, "FORBIDDEN", "Status unavailable") });
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");
		expect(await screen.findByText("Status unavailable")).toBeOnTheScreen();
		const reads = api.callsTo("GET /auth/me").length;

		// The 2FA card's own retry (the passkeys card below offers one too).
		await fireEvent.press(screen.getAllByRole("button", { name: "Try again" }).at(0) ?? screen.getByText("Status unavailable"));

		await waitFor(() => {
			expect(api.callsTo("GET /auth/me").length).toBeGreaterThan(reads);
		});
	});
});

const PHONE_SESSION = sessionJson({ id: "6f1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d21", label: "Alex’s iPhone", isCurrent: true, clientType: "mobile" });
const BROWSER_SESSION = sessionJson({ id: "0b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d22", label: "Chrome 141 on macOS", clientType: "web" });
const SESSIONS = [PHONE_SESSION, BROWSER_SESSION];

describe("Signed-in devices (§10.11)", () => {
	it("lists the devices, current first with a badge and no revoke", async () => {
		stubApi({ "GET /auth/sessions": okPage(SESSIONS) });
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		expect(await screen.findByText("Alex’s iPhone")).toBeOnTheScreen();
		expect(screen.getByText("This device")).toBeOnTheScreen();
		expect(screen.getByText("iPhone 15 Pro · iOS 26")).toBeOnTheScreen();
		expect(screen.getByText("Chrome 141 · macOS 16")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Revoke Alex’s iPhone" })).toBeNull();
		expect(screen.getByRole("button", { name: "Revoke Chrome 141 on macOS" })).toBeOnTheScreen();
	});

	it("asks for one page and appends the next with its cursor on Load more", async () => {
		const api = stubApi({
			"GET /auth/sessions?page=1&limit=20": okPage([PHONE_SESSION], { limit: 1, total: 2, nextCursor: "cursor-2" }),
			"GET /auth/sessions?page=1&limit=20&cursor=cursor-2": okPage([BROWSER_SESSION], { limit: 1, total: 2, page: 2 }),
		});
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		expect(await screen.findByText("Alex’s iPhone")).toBeOnTheScreen();
		expect(screen.queryByText("Chrome 141 · macOS 16")).toBeNull();
		await fireEvent.press(screen.getByRole("button", { name: "Load more devices" }));

		expect(await screen.findByText("Chrome 141 · macOS 16")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Load more devices" })).toBeNull();
		expect(api.callsTo("GET /auth/sessions").map((call) => call.path)).toEqual(["/auth/sessions?page=1&limit=20", "/auth/sessions?page=1&limit=20&cursor=cursor-2"]);
	});

	it("reads the list again from its first page when pulled to refresh", async () => {
		const api = stubApi({
			"GET /auth/sessions?page=1&limit=20": okPage([PHONE_SESSION], { limit: 1, total: 2, nextCursor: "cursor-2" }),
			"GET /auth/sessions?page=1&limit=20&cursor=cursor-2": okPage([BROWSER_SESSION], { limit: 1, total: 2, page: 2 }),
		});
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");
		await fireEvent.press(await screen.findByRole("button", { name: "Load more devices" }));
		await screen.findByText("Chrome 141 · macOS 16");

		await pullToRefresh("devices");

		await waitFor(() => {
			expect(screen.queryByText("Chrome 141 · macOS 16")).toBeNull();
		});
		expect(api.callsTo("GET /auth/sessions").length).toBeGreaterThan(2);
	});

	it("revokes another device after a confirmation naming it, then refreshes the list", async () => {
		let listed = SESSIONS;
		const api = stubApi({
			"GET /auth/sessions": dynamic(() => okPage(listed)),
			"POST /auth/sessions/0b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d22/revoke": dynamic(() => {
				listed = SESSIONS.slice(0, 1);
				return ok({ message: "Session revoked", revokedCurrentSession: false }, 201);
			}),
		});
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Revoke Chrome 141 on macOS" }));
		expect(screen.getByText("Sign out “Chrome 141 on macOS”?")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Sign out device" }));

		expect(await screen.findByText("Chrome 141 on macOS has been signed out.")).toBeOnTheScreen();
		await waitFor(() => {
			expect(screen.queryByRole("button", { name: "Revoke Chrome 141 on macOS" })).toBeNull();
		});
		expect(api.callsTo("GET /auth/sessions").length).toBeGreaterThanOrEqual(2);
	});

	it("goes back to the first page after a revoke, so no page continues from a stale cursor", async () => {
		const SECOND_SESSION = sessionJson({ id: "1b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d23", label: "Firefox 140 on Linux", clientType: "web" });
		let firstPage = [PHONE_SESSION, BROWSER_SESSION];
		const api = stubApi({
			"GET /auth/sessions?page=1&limit=20": dynamic(() => okPage(firstPage, { limit: 2, total: firstPage.length + 1, nextCursor: "cursor-2" })),
			"GET /auth/sessions?page=1&limit=20&cursor=cursor-2": okPage([SECOND_SESSION], { limit: 2, total: 3, page: 2 }),
			"POST /auth/sessions/0b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d22/revoke": dynamic(() => {
				firstPage = [PHONE_SESSION, SECOND_SESSION];
				return ok({ message: "Session revoked", revokedCurrentSession: false }, 201);
			}),
		});
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");
		await fireEvent.press(await screen.findByRole("button", { name: "Load more devices" }));
		expect(await screen.findByText("Firefox 140 on Linux")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Revoke Chrome 141 on macOS" }));
		await fireEvent.press(screen.getByRole("button", { name: "Sign out device" }));

		await waitFor(() => {
			expect(screen.queryByRole("button", { name: "Revoke Chrome 141 on macOS" })).toBeNull();
		});
		// One copy of the session that moved up: the stale second page is gone, not refetched beside it.
		expect(screen.getAllByText("Firefox 140 on Linux")).toHaveLength(1);
		// Back on the first page: its own cursor is offered again for the rest.
		expect(await screen.findByRole("button", { name: "Load more devices" })).toBeOnTheScreen();
		expect(api.callsTo("POST /auth/sessions/0b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d22/revoke")).toHaveLength(1);
	});

	it("keeps the dialog open with the error when the revoke fails, and can cancel", async () => {
		stubApi({
			"GET /auth/sessions": okPage(SESSIONS),
			"POST /auth/sessions/0b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d22/revoke": fail(404, "SESSION_NOT_FOUND", "No such session"),
		});
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Revoke Chrome 141 on macOS" }));
		await fireEvent.press(screen.getByRole("button", { name: "Sign out device" }));
		expect(await screen.findByText("No such session")).toBeOnTheScreen();

		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => {
			expect(screen.queryByText("Sign out “Chrome 141 on macOS”?")).toBeNull();
		});
	});

	it("keeps the dialog while a revoke is in flight, even on the back button, and closes it once the device is signed out", async () => {
		const revoke = held();
		stubApi({ "GET /auth/sessions": okPage(SESSIONS), "POST /auth/sessions/0b1c3b8e-6a64-4b4e-9b7a-2f1f0a6f8d22/revoke": revoke.route });
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Revoke Chrome 141 on macOS" }));
		await fireEvent.press(screen.getByRole("button", { name: "Sign out device" }));
		await waitFor(() => {
			expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
		});
		// Android's back button asks the dialog to close; a sign-out in flight keeps it.
		await fireEvent(modalAround(screen.getByText("Sign out “Chrome 141 on macOS”?")), "requestClose");
		expect(screen.getByText("Sign out “Chrome 141 on macOS”?")).toBeOnTheScreen();

		await act((): void => {
			revoke.answer(ok({ message: "Session revoked", revokedCurrentSession: false }, 201));
		});
		expect(await screen.findByText("Chrome 141 on macOS has been signed out.")).toBeOnTheScreen();
		await waitFor(() => {
			expect(screen.queryByText("Sign out “Chrome 141 on macOS”?")).toBeNull();
		});
	});

	it("shows the empty and the error states", async () => {
		stubApi({ "GET /auth/sessions": okPage([]) });
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");
		expect(await screen.findByText("No devices are signed in to your account.")).toBeOnTheScreen();
	});

	it("retries after a load error", async () => {
		let attempts = 0;
		stubApi({
			"GET /auth/sessions": dynamic(() => {
				attempts += 1;
				return attempts === 1 ? fail(403, "FORBIDDEN", "nope") : okPage(SESSIONS);
			}),
		});
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		expect(await screen.findByText("We couldn't load your devices. Check your connection and try again.")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("Alex’s iPhone")).toBeOnTheScreen();
	});

	it("signs out everywhere after a confirmation that includes this phone", async () => {
		const api = stubApi({ "GET /auth/sessions": okPage(SESSIONS), "POST /auth/logout-all": ok({ message: "Logged out from all devices" }, 201) });
		const { runtime } = await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Sign out everywhere" }));
		const dialog = screen.getByText("Sign out of every device?");
		expect(dialog).toBeOnTheScreen();
		expect(screen.getByText(/including this phone/)).toBeOnTheScreen();
		await fireEvent.press(screen.getAllByRole("button", { name: "Sign out everywhere" }).at(-1) ?? dialog);

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "signedOut", reason: "signedOut" });
		});
		expect(api.callsTo("POST /auth/logout-all").at(0)?.body).toBe(JSON.stringify({ refreshToken: "refresh-1" }));
	});

	it("stays signed in and says so when sign out everywhere fails", async () => {
		stubApi({ "GET /auth/sessions": okPage(SESSIONS), "POST /auth/logout-all": fail(503, "SERVICE_UNAVAILABLE", "down") });
		const { runtime } = await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Sign out everywhere" }));
		await fireEvent.press(screen.getAllByRole("button", { name: "Sign out everywhere" }).at(-1) ?? screen.getByRole("button", { name: "Cancel" }));

		expect(await screen.findByText("Your devices are still signed in. Please try again.")).toBeOnTheScreen();
		expect(runtime.sessionStore.getState().status).toBe("signedIn");
		expect(memorySecureStore.peek("auth.refreshToken")).not.toBeNull();
	});

	it("closes the sign out everywhere question on Cancel, and says it failed when this phone could not put its session away", async () => {
		stubApi({ "GET /auth/sessions": okPage(SESSIONS), "POST /auth/logout-all": ok({ message: "Logged out from all devices" }, 201) });
		await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Sign out everywhere" }));
		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => {
			expect(screen.queryByText("Sign out of every device?")).not.toBeOnTheScreen();
		});

		memorySecureStore.deleteItemAsync.mockRejectedValue(new Error("Keychain unavailable"));
		await fireEvent.press(screen.getByRole("button", { name: "Sign out everywhere" }));
		await fireEvent.press(screen.getAllByRole("button", { name: "Sign out everywhere" }).at(-1) ?? screen.getByRole("button", { name: "Cancel" }));

		expect(await screen.findByText("Your devices are still signed in. Please try again.")).toBeOnTheScreen();
	});

	it("switches to the update screen when sign out everywhere answers 426", async () => {
		stubApi({ "GET /auth/sessions": okPage(SESSIONS), "POST /auth/logout-all": fail(426, "APP_VERSION_UNSUPPORTED", "Update", { minimumVersion: "2.0.0" }) });
		const { runtime } = await renderSignedIn({ "settings/devices": DevicesScreen }, "/settings/devices");

		await fireEvent.press(await screen.findByRole("button", { name: "Sign out everywhere" }));
		await fireEvent.press(screen.getAllByRole("button", { name: "Sign out everywhere" }).at(-1) ?? screen.getByRole("button", { name: "Cancel" }));

		await waitFor(() => {
			expect(runtime.sessionStore.getState()).toEqual({ status: "upgradeRequired", minimumVersion: "2.0.0" });
		});
	});
});

describe("Turn on 2FA / new backup codes from Security", () => {
	/** Inside the real app shell: its header shows the screen's title (by mode). */
	const TWO_FACTOR_SCREENS = {
		"(app)/_layout": AppTabsLayout,
		"(app)/index": markerScreen("home screen"),
		"(app)/search": markerScreen("search screen"),
		"(app)/profile": markerScreen("profile screen"),
		"(app)/settings/_layout": SettingsLayoutModule,
		"(app)/settings/index": markerScreen("settings screen"),
		"(app)/settings/two-factor": TwoFactorSetupScreen,
		"(app)/settings/security": markerScreen("security screen"),
	};

	it("turns 2FA on and refreshes at once, so the token-version bump never signs this device out", async () => {
		const api = stubApi({
			"POST /auth/2fa/setup": ok(twoFactorSetupJson(), 201),
			"POST /auth/2fa/enable": ok({ message: "enabled" }, 201),
			"POST /auth/refresh": refreshAnswer("second"),
		});
		// Opened from Security, as in the app: "Done" goes back there.
		const { runtime } = await renderSignedIn(TWO_FACTOR_SCREENS, "/settings/security");
		await act(async (): Promise<void> => {
			router.push({ pathname: ROUTES.twoFactorSetup, params: { mode: "setup" } });
			await Promise.resolve();
		});

		expect(within(screen.getByTestId("app-header")).getByRole("header", { name: "Turn on two-factor authentication" })).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Set up authenticator app" }));
		await fireEvent.changeText(await screen.findByLabelText("Authentication code"), "123456");
		await fireEvent.press(screen.getByRole("button", { name: "Turn on two-factor authentication" }));

		expect(await screen.findByText("Two-factor authentication is on.")).toBeOnTheScreen();
		expect(api.callsTo("POST /auth/refresh")).toHaveLength(1);
		expect(memorySecureStore.peek("auth.refreshToken")).toBe(JSON.stringify("refresh-second"));
		expect(runtime.sessionStore.getState()).toEqual({ status: "signedIn", session: { scope: "full" } });

		await fireEvent.press(screen.getByRole("checkbox", { name: "I saved my backup codes" }));
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		expect(await screen.findByText("security screen")).toBeOnTheScreen();
	});

	it("rotates: password + current code, then the new secret, the code, and the new backup codes", async () => {
		const api = stubApi({
			"POST /auth/2fa/rotate": ok(twoFactorSetupJson(), 201),
			"POST /auth/2fa/enable": ok({ message: "enabled" }, 201),
			"POST /auth/refresh": dynamic((call) => refreshAnswer(call.body?.includes("refresh-1") === true ? "second" : "third")),
		});
		await renderSignedIn(TWO_FACTOR_SCREENS, "/settings/two-factor?mode=rotate");

		expect(within(screen.getByTestId("app-header")).getByRole("header", { name: "New backup codes" })).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Generate new codes" }));
		expect(await screen.findByText("Password is required")).toBeOnTheScreen();

		await fireEvent.changeText(screen.getByLabelText("Password"), "Secret@123");
		await fireEvent.press(screen.getByRole("button", { name: "Use a backup code instead" }));
		await fireEvent.changeText(screen.getByLabelText("Current backup code"), "abcdefghjkmnpqrs");
		await fireEvent.press(screen.getByRole("button", { name: "Generate new codes" }));

		await fireEvent.changeText(await screen.findByLabelText("Authentication code"), "123456");
		await fireEvent.press(screen.getByRole("button", { name: "Turn on two-factor authentication" }));
		expect(await screen.findByText("Two-factor authentication is on.")).toBeOnTheScreen();

		expect(api.callsTo("POST /auth/2fa/rotate").at(0)?.body).toBe(JSON.stringify({ password: "Secret@123", backupCode: "ABCDEFGHJKMNPQRS" }));
		// Rotating and enabling each bump the token version: one refresh after each.
		expect(api.callsTo("POST /auth/refresh")).toHaveLength(2);

		// Opened straight from a link, with nothing to go back to: "Done" goes to Security.
		await fireEvent.press(screen.getByRole("checkbox", { name: "I saved my backup codes" }));
		await fireEvent.press(screen.getByRole("button", { name: "Done" }));
		expect(await screen.findByText("security screen")).toBeOnTheScreen();
	});

	it("rotates with an authenticator code too", async () => {
		const api = stubApi({ "POST /auth/2fa/rotate": fail(400, "BAD_REQUEST", "The code is not valid") });
		await renderSignedIn(TWO_FACTOR_SCREENS, "/settings/two-factor?mode=rotate");

		await fireEvent.changeText(screen.getByLabelText("Password"), "Secret@123");
		await fireEvent.changeText(screen.getByLabelText("Current authenticator code"), "654321");
		await fireEvent.press(screen.getByRole("button", { name: "Generate new codes" }));

		expect(await screen.findByText("The code is not valid")).toBeOnTheScreen();
		expect(api.callsTo("POST /auth/2fa/rotate").at(0)?.body).toBe(JSON.stringify({ password: "Secret@123", token: "654321" }));
	});

	it("falls back to setup for an unknown mode", async () => {
		stubApi({});
		await renderSignedIn(TWO_FACTOR_SCREENS, "/settings/two-factor?mode=everything");
		expect(within(screen.getByTestId("app-header")).getByRole("header", { name: "Turn on two-factor authentication" })).toBeOnTheScreen();
		expect(screen.getByRole("button", { name: "Set up authenticator app" })).toBeOnTheScreen();
	});
});

const PIXEL_PASSKEY = {
	id: "019b76da-a810-7000-8000-0000000000a1",
	name: "Pixel 9",
	deviceType: "MULTI_DEVICE",
	backedUp: true,
	transports: ["hybrid", "internal"],
	createdAt: 1_786_000_000_000,
	lastUsedAt: null,
};
const REGISTRATION_OPTIONS = {
	challengeId: "019b76da-a810-7000-8000-00000000c0de",
	options: {
		rp: { id: "example.com", name: "Starter" },
		user: { id: "dXNlcg", name: "a@example.com", displayName: "A" },
		challenge: "Y2hhbGxlbmdl",
		pubKeyCredParams: [{ type: "public-key", alg: -7 }],
	},
};

describe("Security — passkeys (ADR 080)", () => {
	it("lists the account's passkeys and how each is kept", async () => {
		stubApi({ "GET /auth/me": ok(userJson()), "GET /auth/passkeys": ok({ passkeys: [PIXEL_PASSKEY] }) });
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		expect(await screen.findByText("Pixel 9")).toBeOnTheScreen();
		expect(screen.getByText("Synced")).toBeOnTheScreen();
		expect(screen.getByText("Not used yet")).toBeOnTheScreen();
	});

	it("adds a passkey: the password again, the phone's credential, then the list reloads", async () => {
		fakePasskey.supportPasskeys();
		fakePasskey.answerNextCreate({ id: "Y3JlZA", rawId: "Y3JlZA", type: "public-key", response: { clientDataJSON: "Y2xpZW50", attestationObject: "YXR0" } });
		let listed: readonly (typeof PIXEL_PASSKEY)[] = [];
		const api = stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": dynamic(() => ok({ passkeys: listed })),
			"POST /auth/passkeys/registration/options": ok(REGISTRATION_OPTIONS, 201),
			"POST /auth/passkeys/registration": dynamic(() => {
				listed = [PIXEL_PASSKEY];
				return ok(PIXEL_PASSKEY, 201);
			}),
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");
		expect(await screen.findByText("No passkeys yet. Add one to sign in without typing a code.")).toBeOnTheScreen();

		await fireEvent.changeText(screen.getByTestId("new-passkey-name"), "Pixel 9");
		await fireEvent.changeText(screen.getByTestId("new-passkey-password"), "Secret@123");
		await fireEvent.press(screen.getByRole("button", { name: "Add passkey" }));

		expect(await screen.findByText("Pixel 9")).toBeOnTheScreen();
		expect(api.callsTo("POST /auth/passkeys/registration/options").at(0)?.body).toBe(JSON.stringify({ password: "Secret@123" }));
		expect(api.callsTo("POST /auth/passkeys/registration").at(0)?.body).toContain('"name":"Pixel 9"');
	});

	it("removes a passkey only after the person confirms", async () => {
		let listed: readonly (typeof PIXEL_PASSKEY)[] = [PIXEL_PASSKEY];
		const api = stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": dynamic(() => ok({ passkeys: listed })),
			"DELETE /auth/passkeys/019b76da-a810-7000-8000-0000000000a1": dynamic(() => {
				listed = [];
				return ok({ message: "Passkey removed" });
			}),
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.press(await screen.findByRole("button", { name: "Remove Pixel 9" }));
		expect(api.callsTo("DELETE /auth/passkeys/019b76da-a810-7000-8000-0000000000a1")).toHaveLength(0);
		expect(screen.getByText('Remove the passkey "Pixel 9"?')).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("button", { name: "Remove passkey" }));

		expect(await screen.findByText("Passkey removed.")).toBeOnTheScreen();
		await waitFor(() => {
			expect(screen.queryByText("Pixel 9")).toBeNull();
		});
	});

	it("keeps the removal dialog while it is in flight, even on the back button, and can be cancelled before", async () => {
		const removal = held();
		stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": ok({ passkeys: [PIXEL_PASSKEY] }),
			"DELETE /auth/passkeys/019b76da-a810-7000-8000-0000000000a1": removal.route,
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.press(await screen.findByRole("button", { name: "Remove Pixel 9" }));
		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => {
			expect(screen.queryByText('Remove the passkey "Pixel 9"?')).toBeNull();
		});

		await fireEvent.press(screen.getByRole("button", { name: "Remove Pixel 9" }));
		await fireEvent.press(screen.getByRole("button", { name: "Remove passkey" }));
		await waitFor(() => {
			expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
		});
		await fireEvent(modalAround(screen.getByText('Remove the passkey "Pixel 9"?')), "requestClose");
		expect(screen.getByText('Remove the passkey "Pixel 9"?')).toBeOnTheScreen();

		await act((): void => {
			removal.answer(ok({ message: "Passkey removed" }));
		});
		expect(await screen.findByText("Passkey removed.")).toBeOnTheScreen();
	});

	it("offers no Add while the passkey has no name", async () => {
		fakePasskey.supportPasskeys();
		stubApi({ "GET /auth/me": ok(userJson()), "GET /auth/passkeys": ok({ passkeys: [] }) });
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.changeText(await screen.findByTestId("new-passkey-name"), "   ");
		await fireEvent.changeText(screen.getByTestId("new-passkey-password"), "Secret@123");

		expect(screen.getByRole("button", { name: "Add passkey" })).toBeDisabled();
	});

	it("says when a passkey lives on one device and when it was last used", async () => {
		stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": ok({ passkeys: [{ ...PIXEL_PASSKEY, backedUp: false, deviceType: "SINGLE_DEVICE", lastUsedAt: Date.now() - 60_000 }] }),
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		expect(await screen.findByText("This device only")).toBeOnTheScreen();
		expect(screen.queryByText("Not used yet")).toBeNull();
	});

	it("says why when the phone's prompt is closed, and keeps what was typed", async () => {
		fakePasskey.supportPasskeys();
		fakePasskey.rejectNext({ error: "UserCancelled", message: "closed" });
		const api = stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": ok({ passkeys: [] }),
			"POST /auth/passkeys/registration/options": ok(REGISTRATION_OPTIONS, 201),
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");
		await fireEvent.changeText(await screen.findByTestId("new-passkey-password"), "Secret@123");

		await fireEvent.press(screen.getByRole("button", { name: "Add passkey" }));

		expect(await screen.findByText("The passkey prompt was closed before it finished. Try again when you're ready.")).toBeOnTheScreen();
		expect(screen.getByTestId("new-passkey-password")).toHaveProp("value", "Secret@123");
		expect(api.callsTo("POST /auth/passkeys/registration")).toHaveLength(0);
	});

	it("offers a retry when the passkeys cannot be loaded", async () => {
		let reads = 0;
		stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": dynamic(() => {
				reads += 1;
				return reads === 1 ? fail(403, "FORBIDDEN", "Not allowed") : ok({ passkeys: [PIXEL_PASSKEY] });
			}),
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.press(await screen.findByRole("button", { name: "Try again" }));

		expect(await screen.findByText("Pixel 9")).toBeOnTheScreen();
	});

	it("keeps a passkey when removing it is cancelled, or refused", async () => {
		const api = stubApi({
			"GET /auth/me": ok(userJson()),
			"GET /auth/passkeys": ok({ passkeys: [PIXEL_PASSKEY] }),
			"DELETE /auth/passkeys/019b76da-a810-7000-8000-0000000000a1": fail(403, "FORBIDDEN", "You can't remove this passkey."),
		});
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		await fireEvent.press(await screen.findByRole("button", { name: "Remove Pixel 9" }));
		await fireEvent.press(screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => {
			expect(screen.queryByText('Remove the passkey "Pixel 9"?')).toBeNull();
		});

		await fireEvent.press(screen.getByRole("button", { name: "Remove Pixel 9" }));
		await fireEvent.press(screen.getByRole("button", { name: "Remove passkey" }));

		expect(await screen.findByText("You can't remove this passkey.")).toBeOnTheScreen();
		expect(api.callsTo("DELETE /auth/passkeys/019b76da-a810-7000-8000-0000000000a1")).toHaveLength(1);
		expect(screen.getByText("Pixel 9")).toBeOnTheScreen();
	});

	it("says this phone can't add one, and still lists them", async () => {
		stubApi({ "GET /auth/me": ok(userJson()), "GET /auth/passkeys": ok({ passkeys: [PIXEL_PASSKEY] }) });
		await renderSignedIn(SECURITY_SCREENS, "/settings/security");

		expect(await screen.findByText("This phone can't use passkeys (it needs Android 9 or iOS 16, and a screen lock).")).toBeOnTheScreen();
		expect(screen.queryByRole("button", { name: "Add passkey" })).toBeNull();
		expect(await screen.findByText("Pixel 9")).toBeOnTheScreen();
	});
});
