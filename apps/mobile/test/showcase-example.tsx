// Renders a showcase example as the showcase does: inside the app's safe area and its toast store, in a frame the
// test can find. Shared by the showcase's render suite and its per-example interaction tests.

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { TestInstance } from "test-renderer";
import * as React from "react";
import { Linking, View } from "react-native";
import { type Metrics, SafeAreaProvider } from "react-native-safe-area-context";

// The kit's handle on the iOS action sheet: the same native module, named in its `.ios` file (rules/04).
import { IOS_ACTION_SHEET } from "@workspace/ui-native/lib/system-picker.ios";

import { ToastStoreProvider } from "../src/features/toast/facade";
import { createToastStore } from "../src/features/toast/store";
import { ToastHost } from "../src/features/toast/toast-host";

/** A phone with a notch and a home indicator: the app's root gives every screen these insets. */
const PHONE_METRICS: Metrics = {
	frame: { x: 0, y: 0, width: 390, height: 844 },
	insets: { top: 47, right: 0, bottom: 34, left: 0 },
};

/** Renders `example` in a frame named `testID`, and checks that it drew. */
export async function renderShowcaseExample(example: React.JSX.Element, testID = "example"): Promise<void> {
	await render(
		<SafeAreaProvider initialMetrics={PHONE_METRICS}>
			<ToastStoreProvider store={createToastStore()}>
				<View testID={testID}>{example}</View>
				{/* The app's toast host, so a toast an example shows can be read and its buttons pressed. */}
				<ToastHost top={PHONE_METRICS.insets.top} bottom={PHONE_METRICS.insets.bottom} />
			</ToastStoreProvider>
		</SafeAreaProvider>,
	);
	expect(screen.getByTestId(testID)).toBeOnTheScreen();
}

/** The device's boundaries an example reaches: iOS's action sheet picks its first option, and links open. */
export function fakeDeviceBoundaries(): void {
	jest.spyOn(IOS_ACTION_SHEET, "showActionSheetWithOptions").mockImplementation((_options, choose): void => {
		choose(0);
	});
	jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
}

/** What a press may start (a sheet's motion, a toast's timer) runs this long before the next step. */
const SETTLE_MS = 2_000;

/** Lets what the last step started run out (fake timers). */
export async function settle(): Promise<void> {
	await act((): void => {
		jest.advanceTimersByTime(SETTLE_MS);
	});
}

/**
 * The fake clock `runOut` needs: timers faked, the microtask queue left real. Jest fakes `queueMicrotask` by default,
 * and React's `act` queues one after every update, so `jest.getTimerCount()` never fell to 0 after a render and a
 * play-out always ran to its whole budget, even once the example had stopped. (Not the suite-wide default: the
 * screens' tests rely on microtasks waiting for the clock.)
 */
export function fakePlayOutClock(): void {
	jest.useFakeTimers({ doNotFake: ["queueMicrotask"] });
}

/** One display frame at 60 Hz: the shortest step a device's screen can show. */
export const FRAME_MS = 16;

/**
 * Moves the fake clock to the next timer, and on to the end of the current display frame if that timer was sooner.
 *
 * Reanimated's Jest mock (react-native-worklets' `mockedRequestAnimationFrame`) schedules each animation frame as a
 * `setTimeout(…, 0)`, which the fake clock runs 1 ms later. A looping animation (a spinner, a pulse) therefore asks
 * for a "frame" every millisecond, sixteen times as often as a screen draws one; stepping to the next timer alone
 * then rendered once per millisecond, and one twelve-second play-out took 12,000 renders instead of 750.
 */
export function advanceOneStep(): void {
	const startedAt = jest.now();
	jest.advanceTimersToNextTimer();
	const elapsed = jest.now() - startedAt;
	if (elapsed < FRAME_MS) {
		jest.advanceTimersByTime(FRAME_MS - elapsed);
	}
}

/**
 * Lets what an example started play out (fake timers): one step (a timer, at least a display frame) per render, until
 * no timer is left or `budgetMs` of the clock has passed. A run sets its next timer in an effect after each render (a
 * character typed, a batch imported, a "Saved" that resets), so a clock jump inside one render moves it a single step.
 */
export async function runOut(budgetMs: number): Promise<void> {
	const endsAt = jest.now() + budgetMs;
	while (jest.getTimerCount() > 0 && jest.now() < endsAt) {
		await act(advanceOneStep);
	}
}

/** A phone-wide slider rail, in points. */
const SLIDER_RAIL_WIDTH = 280;
const SLIDER_RAIL_LAYOUT = { nativeEvent: { layout: { x: 0, y: 0, width: SLIDER_RAIL_WIDTH, height: 4 } } };

/**
 * Lays out every slider's rail. A slider declines touches until its rail has a width, and the testing library
 * then drops every event at it, a screen reader's steps included: a slider that is never measured never moves.
 */
export async function measureSliders(): Promise<void> {
	for (const slider of screen.queryAllByRole("adjustable")) {
		for (const rail of slider.queryAll((node: TestInstance): boolean => Object.hasOwn(node.props, "onLayout"))) {
			await fireEvent(rail, "layout", SLIDER_RAIL_LAYOUT);
		}
	}
}

/** Every plain, checkbox and radio item on screen. */
export function itemsOnScreen(): TestInstance[] {
	return MENU_ITEM_ROLES.flatMap((role: string): TestInstance[] => screen.queryAllByRole(role));
}

const MENU_ITEM_ROLES: readonly string[] = ["menuitem", "checkbox", "radio"];

/** Opens the menu behind the button named `trigger` once per item, picking each in turn; resolves to how many there were. */
export async function pickEveryMenuItem(trigger: string | RegExp): Promise<number> {
	const open = async (): Promise<TestInstance[]> => {
		const before = new Set(itemsOnScreen());
		await fireEvent.press(screen.getByRole("button", { name: trigger }));
		await settle();
		return itemsOnScreen().filter((item: TestInstance): boolean => !before.has(item));
	};
	let items = await open();
	const count = items.length;
	for (let position = 0; position < count; position += 1) {
		if (position > 0) {
			items = await open();
		}
		const item = items.at(position);
		if (item !== undefined) {
			await fireEvent.press(item);
			await settle();
		}
	}
	return count;
}
