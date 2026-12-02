import * as Linking from "expo-linking";
import { act, screen, waitFor } from "expo-router/testing-library";
import * as React from "react";
import { Text } from "react-native";

import { ok, stubApi } from "../../../../test/api-stub";
import { createTestRuntime, markerScreen, renderInApp } from "../../../../test/app-harness";
import { tapPush } from "../../../../test/expo-notifications-fake";
import { testAccessToken } from "../../../../test/jwt";
import { usePushTaps } from "../use-push-taps";

// The link the app was opened by, and how it reads: expo-linking parses a link against the dev server's address,
// which Jest has not got. No link unless a test says so.
jest.mock("expo-linking", () => ({
	...jest.requireActual<object>("expo-linking"),
	useLinkingURL: jest.fn(),
	parse: jest.fn(),
}));

beforeEach((): void => {
	jest.mocked(Linking.useLinkingURL).mockReturnValue(null);
});

const DELIVERY_ID = "0193f2c4-0000-7000-8000-0000000000d1";
const HOME = "Home";

/** The signed-in shell's part that listens for taps, on a screen of its own. */
function HomeWithTaps(): React.JSX.Element {
	usePushTaps();
	return <Text>{HOME}</Text>;
}

async function renderSignedIn(): Promise<void> {
	const runtime = createTestRuntime({}, { status: "signedIn", session: { scope: "full" } });
	await runtime.tokenProvider.saveTokens({ accessToken: testAccessToken(), refreshToken: "refresh-1" });
	await renderInApp(runtime, { "settings/index": HomeWithTaps, "settings/notifications": markerScreen("inbox screen") }, "/settings");
	await screen.findByText(HOME);
}

describe("a tapped push notification", () => {
	it("is reported opened, and opens the inbox", async () => {
		const api = stubApi({ "POST /notifications/push-opened": ok({ ok: true }) });
		await renderSignedIn();

		await act(async (): Promise<void> => {
			tapPush({ deliveryId: DELIVERY_ID });
			await Promise.resolve();
		});

		expect(await screen.findByText("inbox screen")).toBeOnTheScreen();
		await waitFor(() => {
			expect(api.callsTo("POST /notifications/push-opened").at(0)?.body).toBe(JSON.stringify({ deliveryId: DELIVERY_ID }));
		});
	});

	it("is reported opened once when a picture notification opens the app by its link", async () => {
		const api = stubApi({ "POST /notifications/push-opened": ok({ ok: true }) });
		jest.mocked(Linking.useLinkingURL).mockReturnValue(`starter://settings/notifications?delivery=${DELIVERY_ID}`);
		jest.mocked(Linking.parse).mockReturnValue({ scheme: "starter", hostname: "settings", path: "notifications", queryParams: { delivery: DELIVERY_ID } });

		await renderSignedIn();

		await waitFor(() => {
			expect(api.callsTo("POST /notifications/push-opened")).toHaveLength(1);
		});
		expect(api.callsTo("POST /notifications/push-opened").at(0)?.body).toBe(JSON.stringify({ deliveryId: DELIVERY_ID }));
	});

	it("is left alone when it carries no delivery of ours", async () => {
		const api = stubApi({});
		await renderSignedIn();

		await act(async (): Promise<void> => {
			tapPush({ campaign: "spring" });
			await Promise.resolve();
		});

		expect(screen.getByText(HOME)).toBeOnTheScreen();
		expect(api.calls).toHaveLength(0);
	});
});
