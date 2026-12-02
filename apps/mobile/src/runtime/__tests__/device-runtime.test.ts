import { waitFor } from "@testing-library/react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";

import { memorySecureStore } from "../../../test/secure-store-memory";
import { preferencesActions } from "../../features/preferences/actions";
import * as Env from "../../lib/env";
import { createDeviceAppRuntime } from "../device-runtime";

jest.mock("expo-constants", () => ({
	__esModule: true,
	ExecutionEnvironment: { Bare: "bare", Standalone: "standalone", StoreClient: "storeClient" },
	default: { executionEnvironment: "storeClient", expoConfig: { name: "Starter", version: "1.0.0", hostUri: "192.168.1.5:8081" } },
}));
jest.mock("expo-application", () => ({ nativeApplicationVersion: "57.0.0", nativeBuildVersion: "1" }));
jest.mock("expo-device", () => ({ modelName: "iPhone 15 Pro", deviceName: "Alex’s iPhone" }));
jest.mock("uniwind", () => ({ Uniwind: { setTheme: jest.fn() } }));

describe("createDeviceAppRuntime", () => {
	it("wires the real device: Expo's dev host, the app.config version, the app name", () => {
		const runtime = createDeviceAppRuntime();
		expect(runtime).toMatchObject({
			kind: "ready",
			appName: "Starter",
			appVersion: "1.0.0",
			buildNumber: null,
			env: { apiBaseUrl: "http://192.168.1.5:8080", isDevelopment: true },
		});
	});

	it("names the app plainly without a manifest name, keeps a flag device id in Secure Store, and warns about a preference it could not save", async () => {
		// No manifest at all: the version comes from the native build, and the API address from the build's variables
		// (read here while the manifest still names the dev host).
		jest.spyOn(Env, "readRawMobileEnv").mockReturnValue(Env.readRawMobileEnv());
		jest.replaceProperty(Constants, "expoConfig", null);
		jest.replaceProperty(Constants, "executionEnvironment", ExecutionEnvironment.Standalone);
		const warn = jest.spyOn(console, "warn").mockImplementation((): void => undefined);
		const runtime = createDeviceAppRuntime();
		if (runtime.kind !== "ready") {
			throw new Error("Expected a ready runtime");
		}
		expect(runtime.appName).toBe("App");

		const deviceId = await runtime.readFlagDeviceId();
		expect(deviceId).toMatch(/^[0-9a-f-]{36}$/u);

		memorySecureStore.setItemAsync.mockRejectedValue(new Error("Keychain full"));
		runtime.preferencesStore.dispatch(preferencesActions.themeChanged("dark"));
		await waitFor(() => {
			expect(warn).toHaveBeenCalledWith("A preference could not be saved; it applies until the app restarts.", expect.any(Error));
		});
	});
});
