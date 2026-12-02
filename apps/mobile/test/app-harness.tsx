// Renders screens the way the app does: a real app runtime (stores, query
// client, Secure Store token provider, api-client) behind the real providers,
// inside Expo Router's test router. Only the boundaries are fakes: `fetch`
// (test/api-stub.ts), the native modules (jest.setup.ts) and the theme hook.

import { QueryClientProvider } from "@tanstack/react-query";
import { renderRouter } from "expo-router/testing-library";
import { Slot, Stack } from "expo-router";
import * as React from "react";
import { Text, View } from "react-native";

import { StaticFeatureFlagsProvider } from "../src/contexts/feature-flags";
import { AppDrawerStoreProvider } from "../src/features/app-drawer/facade";
import { createAppDrawerStore } from "../src/features/app-drawer/store";
import { PreferencesStoreProvider } from "../src/features/preferences/facade";
import type { PreferencesState } from "../src/features/preferences/state";
import { sessionActions, type RestoredSession } from "../src/features/session/actions";
import { SessionStoreProvider, useRootRoute } from "../src/features/session/facade";
import { ToastStoreProvider } from "../src/features/toast/facade";
import { createToastStore } from "../src/features/toast/store";
import { ToastHost } from "../src/features/toast/toast-host";
import { ApiClientProvider } from "../src/lib/api-context";
import type { BuildIdentity } from "../src/lib/build-identity";
import type { RawMobileEnv } from "../src/lib/env";
import type { ThemePreference } from "../src/lib/secure-store";
import { createAppRuntime, type AppRuntimeInputs, type ReadyAppRuntime } from "../src/runtime/app-runtime";
import { RootStack, withRootGate, type GatedRootRoute } from "../src/runtime/root-navigator";
import { ReadyRuntimeProvider } from "../src/runtime/runtime-context";
import { trackQueryClient } from "./query-clients";

/** The API the tests talk to. It names its port: in development an http:// URL without one gets EXPO_PUBLIC_API_PORT (src/lib/env.ts). */
export const TEST_API_URL = "http://api.test:8080";

export const TEST_RAW_ENV: RawMobileEnv = {
	isDevelopment: true,
	hostUri: "192.168.1.5:8081",
	apiUrl: TEST_API_URL,
	apiPort: undefined,
	iosStoreUrl: undefined,
	androidStoreUrl: undefined,
	showDemoAccount: undefined,
	allowLanHttpApi: undefined,
	showcase: undefined,
};

/** A development build with no update running and no install time: the build line shows its type and version only. */
export const TEST_BUILD_IDENTITY: BuildIdentity = {
	kind: "development",
	runningUpdateCreatedAt: null,
	isEmbeddedLaunch: true,
	readInstalledAt: (): Promise<Date | null> => Promise.resolve(null),
};

export interface TestRuntimeOverrides {
	readonly rawEnv?: RawMobileEnv;
	readonly readAppVersion?: () => string;
	/** The native build number (a store build has one; a development build may not). */
	readonly buildNumber?: string;
	readonly build?: BuildIdentity;
	readonly applyTheme?: (theme: ThemePreference) => void;
	readonly savePreferences?: (preferences: PreferencesState) => Promise<void>;
	readonly readFlagDeviceId?: () => Promise<string | null>;
}

/** The installation's feature flag device id in tests (ADR 087). */
export const TEST_FLAG_DEVICE_ID = "019b76da-a800-7000-8000-000000000030";

export function testRuntimeInputs(overrides: TestRuntimeOverrides = {}): AppRuntimeInputs {
	return {
		rawEnv: overrides.rawEnv ?? TEST_RAW_ENV,
		appName: "Starter",
		readAppVersion: overrides.readAppVersion ?? ((): string => "1.0.0"),
		buildNumber: overrides.buildNumber ?? null,
		build: overrides.build ?? TEST_BUILD_IDENTITY,
		deviceDetails: { modelName: "iPhone 15 Pro", deviceName: "Alex’s iPhone", platform: "ios" },
		readFlagDeviceId: overrides.readFlagDeviceId ?? ((): Promise<string | null> => Promise.resolve(TEST_FLAG_DEVICE_ID)),
		applyTheme: overrides.applyTheme ?? jest.fn(),
		savePreferences: overrides.savePreferences ?? jest.fn((): Promise<void> => Promise.resolve()),
		reportWarning: jest.fn(),
	};
}

/** Thrown when a test asked for a ready runtime and got a configuration error. */
export class UnexpectedConfigErrorRuntime extends Error {}

export function createTestRuntime(overrides: TestRuntimeOverrides = {}, restored: RestoredSession | null = null): ReadyAppRuntime {
	const runtime = createAppRuntime(testRuntimeInputs(overrides));
	if (runtime.kind !== "ready") {
		throw new UnexpectedConfigErrorRuntime(runtime.issue.message);
	}
	trackQueryClient(runtime.queryClient);
	if (restored !== null) {
		runtime.sessionStore.dispatch(sessionActions.restored(restored));
	}
	return runtime;
}

export interface AppProvidersProps {
	readonly runtime: ReadyAppRuntime;
	readonly children: React.ReactNode;
}

/** The providers of src/runtime/app-shell.tsx, without the root guard. */
export function AppProviders({ runtime, children }: AppProvidersProps): React.JSX.Element {
	// The app shell provides these in the app (ADR 046, ADR 047); screens rendered on their own get them here, once per render.
	const [drawerStore] = React.useState(createAppDrawerStore);
	const [toastStore] = React.useState(createToastStore);
	return (
		<ReadyRuntimeProvider runtime={runtime}>
			<ApiClientProvider client={runtime.apiClient}>
				<QueryClientProvider client={runtime.queryClient}>
					<SessionStoreProvider store={runtime.sessionStore}>
						<PreferencesStoreProvider store={runtime.preferencesStore}>
							{/* Every flag at its code default, with no bundle request (the shell mounts the live provider). */}
							<StaticFeatureFlagsProvider bundle={null}>
								<AppDrawerStoreProvider store={drawerStore}>
									<ToastStoreProvider store={toastStore}>
										<View className="flex-1">
											{children}
											<ToastHost top={0} bottom={0} />
										</View>
									</ToastStoreProvider>
								</AppDrawerStoreProvider>
							</StaticFeatureFlagsProvider>
						</PreferencesStoreProvider>
					</SessionStoreProvider>
				</QueryClientProvider>
			</ApiClientProvider>
		</ReadyRuntimeProvider>
	);
}

const SCREEN_OPTIONS = { headerShown: false };

/** A group layout that just renders its child route (`(auth)/_layout`, `(app)/_layout` in tests). */
export function SlotLayout(): React.JSX.Element {
	return <Slot />;
}

/** A placeholder route that only shows its name — for the screens a test navigates to. */
export function markerScreen(name: string): () => React.JSX.Element {
	return function MarkerScreen(): React.JSX.Element {
		return <Text>{name}</Text>;
	};
}

/** A root route file's stand-in: a placeholder gated like the real file (runtime/root-navigator, `withRootGate`). */
export function gatedMarkerScreen(owners: readonly GatedRootRoute[], name: string): () => React.JSX.Element {
	return withRootGate(owners, markerScreen(name));
}

/** A root group layout's stand-in: renders its child route, gated like the real layout. */
export function gatedSlotLayout(owners: readonly GatedRootRoute[]): () => React.JSX.Element {
	return withRootGate(owners, SlotLayout);
}

/** Where the test router is (read after the render settled). */
export interface RenderedApp {
	readonly pathname: () => string;
	readonly pathnameWithParams: () => string;
}

/**
 * Renders `screens` (Expo Router file names → components) inside the app's
 * providers, starting at `initialUrl`.
 */
/**
 * A route as a test registers it: a screen component, or a whole module
 * (`import * as …`) when the router must also read the module's other exports,
 * such as a layout's stack settings.
 */
export type TestRoute = (() => React.JSX.Element) | { readonly default: () => React.JSX.Element };

/** The root navigator on the session's root route, as the app shell renders it (nothing while the session starts). */
function SessionRootStack(): React.JSX.Element | null {
	const route = useRootRoute();
	return route === "starting" ? null : <RootStack route={route} />;
}

/** `renderInApp` through the root navigator: each root route file's gate (`withRootGate`) applies, as in the app. */
export async function renderInRootApp(runtime: ReadyAppRuntime, screens: Readonly<Record<string, TestRoute>>, initialUrl: string): Promise<RenderedApp> {
	function TestRootLayout(): React.JSX.Element {
		return (
			<AppProviders runtime={runtime}>
				<SessionRootStack />
			</AppProviders>
		);
	}
	const view = await renderRouter({ _layout: TestRootLayout, ...screens }, { initialUrl });
	return { pathname: (): string => view.getPathname(), pathnameWithParams: (): string => view.getPathnameWithParams() };
}

export async function renderInApp(runtime: ReadyAppRuntime, screens: Readonly<Record<string, TestRoute>>, initialUrl: string): Promise<RenderedApp> {
	function TestRootLayout(): React.JSX.Element {
		return (
			<AppProviders runtime={runtime}>
				<Stack screenOptions={SCREEN_OPTIONS} />
			</AppProviders>
		);
	}
	const view = await renderRouter({ _layout: TestRootLayout, ...screens }, { initialUrl });
	return { pathname: (): string => view.getPathname(), pathnameWithParams: (): string => view.getPathnameWithParams() };
}
