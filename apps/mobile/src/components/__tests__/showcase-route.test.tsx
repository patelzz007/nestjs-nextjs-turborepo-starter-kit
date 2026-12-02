import { renderRouter, screen } from "expo-router/testing-library";
import * as React from "react";
import { Text } from "react-native";

import * as Env from "../../lib/env";
import { showcaseRoute } from "../showcase-route";

function SettingsMarker(): React.JSX.Element {
	return <Text>settings screen</Text>;
}

function unreachableScreen(): React.ComponentType {
	throw new Error("No showcase screen should be picked from a showcase that did not load");
}

describe("showcaseRoute", () => {
	it("sends the person to Settings when the showcase the build says it carries does not load", async () => {
		jest.spyOn(Env, "isShowcaseBundled").mockReturnValue(true);
		jest.spyOn(Env, "loadBundledShowcase").mockResolvedValue(null);

		await renderRouter({ index: showcaseRoute(unreachableScreen), "settings/index": SettingsMarker }, { initialUrl: "/" });

		expect(await screen.findByText("settings screen")).toBeOnTheScreen();
	});
});
