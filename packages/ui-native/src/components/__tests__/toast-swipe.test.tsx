import { act, render } from "@testing-library/react-native";
import * as React from "react";
import { PanResponder, type GestureResponderEvent, type PanResponderCallbacks, type PanResponderGestureState } from "react-native";

import { Toast, type ToastProps } from "../toast";

// RNTL asks a responder whether it wants a touch with no gesture at all, which a swipe that needs
// movement declines, so it never delivers the swipe. The toast's own PanResponder handlers are
// driven directly instead, with the gesture states a device would hand them.

function toast(overrides: Partial<ToastProps> = {}): React.JSX.Element {
	return <Toast tone="info" message="Synced." durationMs={null} offscreenOffset={100} leaving={false} onDismiss={jest.fn()} onLeft={jest.fn()} {...overrides} />;
}

function gesture(dx: number, dy: number, vy = 0): PanResponderGestureState {
	return { stateID: 1, moveX: dx, moveY: dy, x0: 0, y0: 0, dx, dy, vx: 0, vy, numberActiveTouches: 1 };
}

const NO_TOUCHES: GestureResponderEvent["nativeEvent"]["touches"] = [];

/** A touch event: the toast's handlers read only the gesture state beside it. */
function touchEvent(): GestureResponderEvent {
	return {
		nativeEvent: { changedTouches: NO_TOUCHES, identifier: 1, locationX: 0, locationY: 0, pageX: 0, pageY: 0, target: 1, timestamp: 0, touches: NO_TOUCHES },
		currentTarget: 1,
		target: 1,
		bubbles: false,
		cancelable: false,
		defaultPrevented: false,
		eventPhase: 0,
		isTrusted: true,
		preventDefault: jest.fn(),
		isDefaultPrevented: (): boolean => false,
		stopPropagation: jest.fn(),
		isPropagationStopped: (): boolean => false,
		persist: jest.fn(),
		timeStamp: 0,
		type: "touch",
		dispatchConfig: { registrationName: "onResponderMove" },
		touchHistory: { indexOfSingleActiveTouch: 0, mostRecentTimeStamp: 0, numberActiveTouches: 1, touchBank: [] },
	};
}

/** Renders the toast and hands back the swipe handlers it gave its PanResponder. */
async function swipeOf(overrides: Partial<ToastProps>): Promise<PanResponderCallbacks> {
	const create = jest.spyOn(PanResponder, "create");
	await render(toast(overrides));
	const [config = {}] = create.mock.lastCall ?? [];
	return config;
}

beforeEach((): void => {
	jest.useFakeTimers();
});

afterEach((): void => {
	jest.useRealTimers();
	jest.restoreAllMocks();
});

describe("Toast swipes", () => {
	it("claims an upward drag on a toast from the top, but not a sideways or downward one", async () => {
		const swipe = await swipeOf({});

		expect(swipe.onMoveShouldSetPanResponder?.(touchEvent(), gesture(0, -20))).toBe(true);
		expect(swipe.onMoveShouldSetPanResponder?.(touchEvent(), gesture(40, -10))).toBe(false);
		expect(swipe.onMoveShouldSetPanResponder?.(touchEvent(), gesture(0, 20))).toBe(false);
	});

	it("dismisses when swiped far or fast enough towards its edge, and springs back otherwise", async () => {
		const onDismiss = jest.fn();
		const swipe = await swipeOf({ onDismiss });

		await act((): void => {
			swipe.onPanResponderMove?.(touchEvent(), gesture(0, -30));
			swipe.onPanResponderMove?.(touchEvent(), gesture(0, 30));
			swipe.onPanResponderRelease?.(touchEvent(), gesture(0, -10, -0.1));
			swipe.onPanResponderTerminate?.(touchEvent(), gesture(0, -10));
		});
		expect(onDismiss).not.toHaveBeenCalled();

		await act((): void => {
			swipe.onPanResponderRelease?.(touchEvent(), gesture(0, -60));
			swipe.onPanResponderRelease?.(touchEvent(), gesture(0, -10, -1));
		});
		expect(onDismiss).toHaveBeenCalledTimes(2);
	});

	it("dismisses a toast from the bottom when swiped down", async () => {
		const onDismiss = jest.fn();
		const swipe = await swipeOf({ onDismiss, edge: "bottom" });

		expect(swipe.onMoveShouldSetPanResponder?.(touchEvent(), gesture(0, 20))).toBe(true);
		await act((): void => {
			swipe.onPanResponderRelease?.(touchEvent(), gesture(0, 60));
		});
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});
});
