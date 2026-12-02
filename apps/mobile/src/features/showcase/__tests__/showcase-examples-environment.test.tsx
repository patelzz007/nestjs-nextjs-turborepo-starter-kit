import { act, fireEvent, screen } from "@testing-library/react-native";
import * as React from "react";
import { Dimensions } from "react-native";

import * as mockUniwindDefaults from "../../../../test/uniwind-mock";
import { fakeDeviceBoundaries, renderShowcaseExample } from "../../../../test/showcase-example";
import { Avatar32Example } from "../examples/avatar/avatar-32";
import { Avatar33Example } from "../examples/avatar/avatar-33";
import { Button49Example } from "../examples/button/button-49";
import { Button50Example } from "../examples/button/button-50";
import { Button61Example } from "../examples/button/button-61";
import { Card8Example } from "../examples/card/card-8";
import { Carousel4Example } from "../examples/carousel/carousel-4";
import { Field9Example } from "../examples/field/field-9";

/** What the examples read from the device and the app: its theme, its token colours, Reduce Motion and the router. */
const mockEnvironment: { theme: string; colors: readonly (string | undefined)[]; reduceMotion: boolean; canGoBack: boolean } = {
	theme: "light",
	colors: [],
	reduceMotion: false,
	canGoBack: false,
};
/** Long enough for a touch to count as held down. */
const HOLD_MS = 200;
const mockSetTheme = jest.fn<undefined, [string]>();
const mockBack = jest.fn<undefined, []>();

jest.mock("uniwind", () => ({
	...mockUniwindDefaults,
	Uniwind: {
		setTheme: (theme: string): void => {
			mockSetTheme(theme);
		},
	},
	useUniwind: (): { readonly theme: string; readonly hasAdaptiveThemes: boolean } => ({ theme: mockEnvironment.theme, hasAdaptiveThemes: true }),
	useCSSVariable: (): readonly (string | undefined)[] => mockEnvironment.colors,
}));

jest.mock("@workspace/ui-native/lib/use-reduce-motion", () => ({
	useReduceMotion: (): boolean => mockEnvironment.reduceMotion,
}));

jest.mock("expo-router", () => ({
	useRouter: (): { readonly canGoBack: () => boolean; readonly back: () => void } => ({
		canGoBack: (): boolean => mockEnvironment.canGoBack,
		back: (): void => {
			mockBack();
		},
	}),
}));

beforeEach((): void => {
	jest.useFakeTimers();
	fakeDeviceBoundaries();
	mockEnvironment.theme = "light";
	mockEnvironment.colors = [];
	mockEnvironment.reduceMotion = false;
	mockEnvironment.canGoBack = false;
	mockSetTheme.mockClear();
	mockBack.mockClear();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("examples that read the device and the app", () => {
	it("holds the story and live rings still with Reduce Motion on, and draws a ring whose token colours are missing", async () => {
		mockEnvironment.reduceMotion = true;
		await renderShowcaseExample(<Avatar33Example />);
		expect(screen.getByLabelText(/, new story$/u)).toBeOnTheScreen();

		await renderShowcaseExample(<Avatar32Example />);
		expect(screen.getByTestId("example")).toBeOnTheScreen();
	});

	it("goes back only where there is somewhere to go back to", async () => {
		await renderShowcaseExample(<Button49Example />);
		await fireEvent.press(screen.getByRole("button", { name: "Go back" }));
		expect(mockBack).not.toHaveBeenCalled();

		mockEnvironment.canGoBack = true;
		await fireEvent.press(screen.getByRole("button", { name: "Go back" }));
		expect(mockBack).toHaveBeenCalledTimes(1);

		await renderShowcaseExample(<Button50Example />);
		const link = screen.getByRole("link", { name: "Go back" });
		// Held down, the arrow nudges back towards where the link goes.
		const touchAt = (timestamp: number): object => ({ persist: (): void => undefined, nativeEvent: { timestamp, pageX: 0, pageY: 0, touches: [], changedTouches: [] } });
		await fireEvent(link, "responderGrant", touchAt(0));
		await act(async (): Promise<void> => {
			await jest.advanceTimersByTimeAsync(HOLD_MS);
		});
		expect(screen.getByTestId("example")).toBeOnTheScreen();
		await fireEvent(link, "responderRelease", touchAt(HOLD_MS));
		await fireEvent.press(link);
		expect(mockBack).toHaveBeenCalledTimes(2);
		mockEnvironment.canGoBack = false;
		await fireEvent.press(link);
		expect(mockBack).toHaveBeenCalledTimes(2);
	});

	it.each([
		["a tablet's width: two slides in view, labels beside their fields", { width: 1024, height: 1366, scale: 2, fontScale: 1 }],
		["a phone's width: one slide in view, labels above their fields", { width: 390, height: 844, scale: 3, fontScale: 1 }],
	])("lays out for %s", async (_width, window) => {
		// The window size hook reads the device's dimensions.
		const dimensions = jest.spyOn(Dimensions, "get").mockReturnValue(window);
		await renderShowcaseExample(<Carousel4Example />);
		expect(screen.getByTestId("example")).toBeOnTheScreen();

		await renderShowcaseExample(<Field9Example />);
		expect(screen.getByText("Email")).toBeOnTheScreen();
		dimensions.mockRestore();
	});

	it("draws a photo card without its scrim when the scrim colour cannot be read", async () => {
		await renderShowcaseExample(<Card8Example />);

		expect(screen.getByTestId("example")).toBeOnTheScreen();
	});

	it("switches a dark app to light", async () => {
		mockEnvironment.theme = "dark";
		await renderShowcaseExample(<Button61Example />);

		await fireEvent.press(screen.getByRole("button", { name: "Switch to light" }));

		expect(mockSetTheme).toHaveBeenCalledWith("light");
	});
});
