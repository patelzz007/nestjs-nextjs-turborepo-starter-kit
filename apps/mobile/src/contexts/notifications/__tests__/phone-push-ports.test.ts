import * as Notifications from "expo-notifications";
import { z } from "zod";

import { firebaseInstallationId } from "../firebase-installation-id";
import { nativeTokenOf, phonePushPorts } from "../phone-push-ports";

const DevicePushTokenSchema = z.object({ data: z.string() });

describe("this phone's push ports", () => {
	it("reads a native token from a token event, and nothing from one that carries none", () => {
		expect(nativeTokenOf({ type: "android", data: "fcm-token" })).toBe("fcm-token");
		expect(nativeTokenOf({ type: "android", data: "" })).toBeNull();
	});

	it("asks the OS for the current token when it was not just handed one, and uses the one it was", async () => {
		const register = jest.fn((): Promise<void> => Promise.resolve());
		// The test double's token, read through a schema (the mocked module types it loosely).
		const { data: current } = DevicePushTokenSchema.parse(await Notifications.getDevicePushTokenAsync());

		await expect(phonePushPorts(register).nativeToken()).resolves.toBe(current);
		await expect(phonePushPorts(register, "rotated-token").nativeToken()).resolves.toBe("rotated-token");
	});

	it("reads this installation's Firebase ID through Firebase", async () => {
		await expect(phonePushPorts(jest.fn()).installationId()).resolves.toBe(await firebaseInstallationId());
	});
});
