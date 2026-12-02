import { render } from "@testing-library/react-native";
import { renderRouter, screen } from "expo-router/testing-library";
import * as SplashScreen from "expo-splash-screen";
import * as React from "react";
import { Text } from "react-native";
import { z } from "zod";

import { createAppRuntime } from "../../runtime/app-runtime";
import { createDeviceAppRuntime } from "../../runtime/device-runtime";
import { createTestRuntime, markerScreen, testRuntimeInputs, TEST_BUILD_IDENTITY, TEST_RAW_ENV, gatedMarkerScreen, gatedSlotLayout } from "../../../test/app-harness";
import { memorySecureStore } from "../../../test/secure-store-memory";
import AuthLayout from "../../app/auth/(forms)/_layout";
import ConfigErrorScreen from "../../app/config-error";
import RootLayout, { ErrorBoundary, warnCrashReportingProblem } from "../../app/_layout";
import AuthFolderLayout from "../../app/auth/_layout";

// The splash screen refuses as on a fast refresh: already kept up, already hidden. The layout shrugs both off.
jest.mock("expo-splash-screen", () => ({
	hideAsync: jest.fn(() => Promise.reject(new Error("Already hidden"))),
	preventAutoHideAsync: jest.fn(() => Promise.reject(new Error("Already prevented"))),
}));
jest.mock("../../runtime/device-runtime", () => ({ createDeviceAppRuntime: jest.fn() }));
// A phone's starting metrics, as the native module reports them (the library's Jest stand-in has none).
jest.mock("react-native-safe-area-context", (): object => ({
	...jest.requireActual<object>("react-native-safe-area-context"),
	initialWindowMetrics: { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } },
}));

/** Captured at import time: jest's clearMocks resets call counts before every test. */
const splashPreventedOnImport = jest.mocked(SplashScreen.preventAutoHideAsync).mock.calls.length;

function HomeMarker(): React.JSX.Element {
	return <Text>home screen</Text>;
}

describe("RootLayout", () => {
	it("says on the console when crash reporting could not start", () => {
		const warn = jest.spyOn(console, "warn").mockImplementation((): void => undefined);
		const failure = new Error("Firebase is not configured");

		warnCrashReportingProblem("Crash reporting is off", failure);

		expect(warn).toHaveBeenCalledWith("Crash reporting is off", failure);
	});

	it("keeps the splash screen up from the start", () => {
		expect(splashPreventedOnImport).toBe(1);
	});

	it("shows the crash screen, in a safe area of its own, for a screen that throws", async () => {
		const retry = jest.fn((): Promise<void> => Promise.resolve());
		await render(<ErrorBoundary error={new Error("render failed")} retry={retry} />);

		expect(await screen.findByText("Something went wrong")).toBeOnTheScreen();
	});

	it("shows only the configuration error when the environment is invalid", async () => {
		jest
			.mocked(createDeviceAppRuntime)
			.mockReturnValue(createAppRuntime(testRuntimeInputs({ rawEnv: { ...TEST_RAW_ENV, isDevelopment: false, apiUrl: "http://plain.example.com" } })));
		await renderRouter({ _layout: RootLayout, "config-error": ConfigErrorScreen, "(app)/_layout": gatedSlotLayout(["app"]), "(app)/index": HomeMarker }, { initialUrl: "/" });

		expect(screen.getByText("The app is not configured")).toBeOnTheScreen();
		expect(screen.getByText("EXPO_PUBLIC_API_URL must be an https:// URL.")).toBeOnTheScreen();
		expect(screen.getByText("https://api.example.com")).toBeOnTheScreen();
		expect(screen.queryByText("http://plain.example.com")).toBeNull();
		expect(screen.queryByText("home screen")).toBeNull();
		expect(SplashScreen.hideAsync).toHaveBeenCalled();
	});
});

describe("RootLayout with a valid environment", () => {
	it("renders the app shell, which restores the session and opens sign-in", async () => {
		memorySecureStore.seed("prefs.onboarding.completed", "true");
		jest.mocked(createDeviceAppRuntime).mockReturnValue(createTestRuntime());
		await renderRouter(
			{
				_layout: RootLayout,
				"auth/_layout": AuthFolderLayout,
				"auth/(forms)/_layout": gatedSlotLayout(["auth", "enroll-two-factor", "verify-email"]),
				"auth/(forms)/sign-in": gatedMarkerScreen(["auth"], "sign-in screen"),
				"(app)/_layout": gatedSlotLayout(["app"]),
				"(app)/index": HomeMarker,
			},
			{ initialUrl: "/" },
		);

		expect(await screen.findByText("sign-in screen")).toBeOnTheScreen();
	});

	it("opens sign-in at `/` through the real (auth) layout, which has no index of its own", async () => {
		memorySecureStore.seed("prefs.onboarding.completed", "true");
		// The app opens at `/`, the (app) group's Home. Signed out, the guard protects it and the
		// router falls back to the (auth) group — a Stack of several screens with no index — which
		// must land on sign-in, not on a sibling screen or on nothing.
		jest.mocked(createDeviceAppRuntime).mockReturnValue(createTestRuntime());
		const view = await renderRouter(
			{
				_layout: RootLayout,
				"auth/_layout": AuthFolderLayout,
				"auth/(forms)/_layout": AuthLayout,
				"auth/(forms)/forgot-password": markerScreen("forgot-password screen"),
				"auth/(forms)/sign-in": gatedMarkerScreen(["auth"], "sign-in screen"),
				"auth/(forms)/sign-up": markerScreen("sign-up screen"),
				"auth/(forms)/two-factor": markerScreen("two-factor screen"),
				"auth/(forms)/verify-device": markerScreen("verify-device screen"),
				"(app)/_layout": gatedSlotLayout(["app"]),
				"(app)/index": HomeMarker,
			},
			{ initialUrl: "/" },
		);

		expect(await screen.findByText("sign-in screen")).toBeOnTheScreen();
		expect(view.getPathname()).toBe("/auth/sign-in");
		expect(screen.queryByText("home screen")).toBeNull();
		// The (auth) layout frames every signed-out screen in the AuthShell, branded with the app's name (ADR 039).
		expect(screen.getByTestId("auth-shell")).toBeOnTheScreen();
		expect(screen.getByRole("header", { name: "Starter" })).toBeOnTheScreen();
	});
});

describe("the sign-in screens' build line", () => {
	it("adds when the running update was published under the build's type and version", async () => {
		memorySecureStore.seed("prefs.onboarding.completed", "true");
		jest
			.mocked(createDeviceAppRuntime)
			.mockReturnValue(createTestRuntime({ build: { ...TEST_BUILD_IDENTITY, runningUpdateCreatedAt: new Date(Date.UTC(2026, 10, 20, 9, 30)), isEmbeddedLaunch: false } }));
		await renderRouter(
			{
				_layout: RootLayout,
				"auth/_layout": AuthFolderLayout,
				"auth/(forms)/_layout": AuthLayout,
				"auth/(forms)/sign-in": gatedMarkerScreen(["auth"], "sign-in screen"),
				"(app)/_layout": gatedSlotLayout(["app"]),
				"(app)/index": HomeMarker,
			},
			{ initialUrl: "/" },
		);

		expect(await screen.findByText("sign-in screen")).toBeOnTheScreen();
		expect(screen.getByText(/^Updated /u)).toBeOnTheScreen();
	});
});

/** The global object, as the holder of React Native's development flag (checked, then the same object back). */
const DevFlagHolderSchema = z.custom<Record<"__DEV__", boolean>>((value): boolean => z.object({ __DEV__: z.boolean() }).safeParse(value).success);

describe("ConfigErrorScreen", () => {
	it("still renders when no issue was provided", async () => {
		await renderRouter({ "config-error": ConfigErrorScreen }, { initialUrl: "/config-error" });
		expect(screen.getByText("The configuration could not be read.")).toBeOnTheScreen();
	});

	it("leaves out the developer's how-to in a release build", async () => {
		// React Native's `__DEV__` global, which TypeScript knows only as a name (not as a property of globalThis).
		jest.replaceProperty(DevFlagHolderSchema.parse(globalThis), "__DEV__", false);

		await renderRouter({ "config-error": ConfigErrorScreen }, { initialUrl: "/config-error" });

		expect(screen.getByText("The configuration could not be read.")).toBeOnTheScreen();
		expect(screen.queryByText(/apps\/mobile\/\.env/)).toBeNull();
	});
});
