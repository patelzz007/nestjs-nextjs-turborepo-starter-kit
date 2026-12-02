import { fireEvent, screen, waitFor } from "expo-router/testing-library";
import { Text } from "react-native";
import * as React from "react";

import { stubApi } from "../../../../../test/api-stub";
import { createTestRuntime, renderInApp, type RenderedApp } from "../../../../../test/app-harness";
import { testAccessToken } from "../../../../../test/jwt";
import ShowcaseComponentRoute from "../../../../app/(app)/showcase/[slug]/index";
import ShowcaseDocsRoute from "../../../../app/(app)/showcase/[slug]/docs";
import ShowcaseIndexRoute from "../../../../app/(app)/showcase/index";
import type * as Api from "../../../../features/showcase/generated/api";
import type { LoadApiEntries } from "../../../../features/showcase/generated/api";
import type * as Content from "../../../../features/showcase/generated/content";
import type { LoadShowcaseContent } from "../../../../features/showcase/generated/content";
import type * as FeatureSets from "../../../../features/showcase/generated/feature-sets";
import type { LoadShowcaseComponent } from "../../../../features/showcase/generated/feature-sets";

/** How many times the Button examples have been asked for: the first ask fails, as a dropped bundle would. */
let mockButtonLoads = 0;

// The button's examples load on the second try, no other component's load at all, and no component has written
// content or an API reference.
jest.mock("../../../../features/showcase/generated/feature-sets", (): typeof FeatureSets => ({
	SHOWCASE_FEATURE_SETS: new Map<string, LoadShowcaseComponent>([
		[
			"button",
			(): ReturnType<LoadShowcaseComponent> => {
				mockButtonLoads += 1;
				const real = jest.requireActual<typeof FeatureSets>("../../../../features/showcase/generated/feature-sets").SHOWCASE_FEATURE_SETS.get("button");
				return mockButtonLoads === 1 || real === undefined ? Promise.reject(new Error("The bundle did not load")) : real();
			},
		],
	]),
}));
jest.mock("../../../../features/showcase/generated/content", (): typeof Content => ({ SHOWCASE_CONTENT: new Map<string, LoadShowcaseContent>() }));
jest.mock("../../../../features/showcase/generated/api", (): typeof Api => ({ SHOWCASE_API: new Map<string, LoadApiEntries>() }));

function SettingsStub(): React.JSX.Element {
	return <Text>Settings</Text>;
}

async function renderShowcase(url: string): Promise<RenderedApp> {
	const runtime = createTestRuntime({}, { status: "signedIn", session: { scope: "full" } });
	await runtime.tokenProvider.saveTokens({ accessToken: testAccessToken(), refreshToken: "refresh-1" });
	return renderInApp(
		runtime,
		{ "showcase/index": ShowcaseIndexRoute, "showcase/[slug]/index": ShowcaseComponentRoute, "showcase/[slug]/docs": ShowcaseDocsRoute, "settings/index": SettingsStub },
		url,
	);
}

beforeEach((): void => {
	mockButtonLoads = 0;
});

describe("the showcase, when its content is missing or does not load", () => {
	it("offers a retry when a component's examples fail to load, and shows them on the retry", async () => {
		stubApi({});
		await renderShowcase("/showcase/button");

		expect(await screen.findByText("The examples could not load.")).toBeOnTheScreen();
		expect(screen.queryByTestId("showcase-guidance")).toBeNull();

		await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
		await waitFor((): void => {
			expect(screen.getByTestId("showcase-feature-default")).toBeOnTheScreen();
		});
	});

	it("says a component's examples could not load when it has none, and that it has no docs yet", async () => {
		stubApi({});
		await renderShowcase("/showcase/accordion");
		expect(await screen.findByText("The examples could not load.")).toBeOnTheScreen();

		await renderShowcase("/showcase/accordion/docs");
		expect(await screen.findByText("This component has no docs yet.")).toBeOnTheScreen();
	});
});
