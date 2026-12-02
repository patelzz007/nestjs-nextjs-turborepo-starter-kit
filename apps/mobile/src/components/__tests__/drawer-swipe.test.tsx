import { act, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { PanResponder, Text, type GestureResponderEvent, type PanResponderCallbacks, type PanResponderGestureState } from "react-native";
import { SafeAreaProvider, type Metrics } from "react-native-safe-area-context";

import { Drawer } from "../drawer";

// RNTL asks a responder whether it wants a touch with no gesture at all, which a drag that needs
// movement declines, so it never delivers the drag. The drawer's PanResponder handlers (the edge
// that opens it, the panel that closes it) are driven directly, with the gesture states a device
// would hand them.

const METRICS: Metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const PANEL_TEXT = "Panel content";
const APP_TEXT = "App content";

function gesture(dx: number, vx = 0): PanResponderGestureState {
	return { stateID: 1, moveX: dx, moveY: 0, x0: 0, y0: 0, dx, dy: 0, vx, vy: 0, numberActiveTouches: 1 };
}

const NO_TOUCHES: GestureResponderEvent["nativeEvent"]["touches"] = [];

/** A touch event: the drawer's handlers read only the gesture state beside it. */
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

interface Responders {
	/** The strip at the left edge: a drag from it opens the drawer. */
	readonly edge: PanResponderCallbacks;
	/** The open panel: a drag on it closes the drawer. */
	readonly panel: PanResponderCallbacks;
}

/** Renders the drawer and hands back the PanResponder handlers it made last. */
async function respondersOf(open: boolean, onOpen: jest.Mock, onClose: jest.Mock): Promise<Responders> {
	const create = jest.spyOn(PanResponder, "create");
	await render(
		<SafeAreaProvider initialMetrics={METRICS}>
			<Drawer open={open} onOpen={onOpen} onClose={onClose} accessibilityLabel="Menu" closeLabel="Close menu" panel={<Text>{PANEL_TEXT}</Text>}>
				<Text>{APP_TEXT}</Text>
			</Drawer>
		</SafeAreaProvider>,
	);
	const configs = create.mock.calls.map(([config]: [PanResponderCallbacks]): PanResponderCallbacks => config);
	return {
		edge: configs.findLast((config: PanResponderCallbacks): boolean => config.onPanResponderGrant !== undefined) ?? {},
		panel: configs.findLast((config: PanResponderCallbacks): boolean => config.onPanResponderGrant === undefined) ?? {},
	};
}

afterEach((): void => {
	jest.restoreAllMocks();
});

describe("Drawer swipes", () => {
	it("opens from a drag across from the left edge, and stays shut when the drag is taken away", async () => {
		const onOpen = jest.fn();
		const onClose = jest.fn();
		const { edge } = await respondersOf(false, onOpen, onClose);

		expect(edge.onMoveShouldSetPanResponder?.(touchEvent(), gesture(20))).toBe(true);
		expect(edge.onMoveShouldSetPanResponder?.(touchEvent(), gesture(-20))).toBe(false);
		await act((): void => {
			edge.onPanResponderGrant?.(touchEvent(), gesture(0));
			edge.onPanResponderMove?.(touchEvent(), gesture(100));
			edge.onPanResponderTerminate?.(touchEvent(), gesture(100));
		});
		expect(onOpen).not.toHaveBeenCalled();
		expect(onClose).not.toHaveBeenCalled();

		await act((): void => {
			edge.onPanResponderRelease?.(touchEvent(), gesture(300));
		});
		expect(onOpen).toHaveBeenCalledTimes(1);
	});

	it("closes from a drag back across the open panel, and stays open when the drag is taken away", async () => {
		const onOpen = jest.fn();
		const onClose = jest.fn();
		const { panel } = await respondersOf(true, onOpen, onClose);
		expect(screen.getByText(PANEL_TEXT)).toBeOnTheScreen();

		expect(panel.onMoveShouldSetPanResponder?.(touchEvent(), gesture(-20))).toBe(true);
		await act((): void => {
			panel.onPanResponderMove?.(touchEvent(), gesture(-50));
			panel.onPanResponderTerminate?.(touchEvent(), gesture(-50));
		});
		expect(onClose).not.toHaveBeenCalled();

		await act((): void => {
			panel.onPanResponderRelease?.(touchEvent(), gesture(-300));
		});
		expect(onClose).toHaveBeenCalledTimes(1);
		expect(onOpen).not.toHaveBeenCalled();
	});
});
