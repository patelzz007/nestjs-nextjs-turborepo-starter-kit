import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import * as React from "react";
import { Pressable, StatusBar, Text } from "react-native";

import * as mockUniwindDefaults from "../../../../test/uniwind-mock";
import { ok, stubApi } from "../../../../test/api-stub";
import { createTestRuntime, renderInApp } from "../../../../test/app-harness";
import { profileJson, userJson } from "../../../../test/fixtures";
import { testAccessToken } from "../../../../test/jwt";
import AppTabsLayout from "../../../app/(app)/_layout";
import { usePageHeaderScroll } from "../../../lib/page-header-scroll";

const mockTheme = { current: "light" };

jest.mock("uniwind", () => ({
	...mockUniwindDefaults,
	useUniwind: (): { readonly theme: string; readonly hasAdaptiveThemes: boolean } => ({ theme: mockTheme.current, hasAdaptiveThemes: true }),
}));

/** The header's subtitle line, as its layout reports it: how far the header collapses. */
const SUBTITLE_LINE_HEIGHT = 35.2;

/** A page reading the scroll link the shell hands every page: how far the header collapses over it. */
function CollapseProbe(): React.JSX.Element {
	const scroll = usePageHeaderScroll();
	const [read, setRead] = React.useState<string>("not read");
	const readDistance = React.useCallback((): void => {
		setRead(`collapses ${String(scroll?.collapseDistance.get())}`);
	}, [scroll]);
	return (
		<Pressable accessibilityRole="button" accessibilityLabel="Read how far the header collapses" onPress={readDistance}>
			<Text>{read}</Text>
		</Pressable>
	);
}

async function renderShell(): Promise<void> {
	stubApi({ "GET /auth/me": ok(userJson()), "GET /auth/profile": ok(profileJson()) });
	const runtime = createTestRuntime({}, { status: "signedIn", session: { scope: "full" } });
	await runtime.tokenProvider.saveTokens({ accessToken: testAccessToken(), refreshToken: "refresh-1" });
	await renderInApp(runtime, { "(app)/_layout": AppTabsLayout, "(app)/index": CollapseProbe }, "/");
	expect(await screen.findByText("not read")).toBeOnTheScreen();
}

describe("the app shell", () => {
	afterEach((): void => {
		mockTheme.current = "light";
	});

	it("hands the pages how far its header collapses, as the header measures its subtitle line", async () => {
		await renderShell();

		await fireEvent(screen.getByTestId("app-header-subtitle-clip"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: SUBTITLE_LINE_HEIGHT } } });
		await fireEvent.press(screen.getByText("not read"));

		expect(screen.getByText("collapses 35")).toBeOnTheScreen();
	});

	it("draws the status bar's icons light over a dark theme", async () => {
		mockTheme.current = "dark";
		// React Native's StatusBar renders nothing: the style it asks for is what the test reads.
		const pushStatusBarStyle = jest.spyOn(StatusBar, "pushStackEntry");
		await renderShell();

		await waitFor(() => {
			expect(pushStatusBarStyle).toHaveBeenCalledWith(expect.objectContaining({ barStyle: "light-content" }));
		});
		pushStatusBarStyle.mockRestore();
	});
});
