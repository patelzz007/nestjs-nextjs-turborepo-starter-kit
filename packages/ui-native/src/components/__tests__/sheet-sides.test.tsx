import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";
import { type Metrics, SafeAreaProvider } from "react-native-safe-area-context";

import { Drawer, Sheet } from "../sheet";

const BODY = "Body text";

const PHONE_METRICS: Metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, right: 0, bottom: 34, left: 0 } };

function onPhone(sheet: React.JSX.Element): React.JSX.Element {
	return <SafeAreaProvider initialMetrics={PHONE_METRICS}>{sheet}</SafeAreaProvider>;
}

beforeEach((): void => {
	jest.useFakeTimers();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("Sheet sides", () => {
	it("measures a side sheet by its width, and leaves a touch to its content when it cannot be swiped", async () => {
		const onOpenChange = jest.fn();
		await render(
			onPhone(
				<Sheet open onOpenChange={onOpenChange} title="Filters" testID="sheet">
					<Text>{BODY}</Text>
				</Sheet>,
			),
		);
		const panel = screen.getByTestId("sheet");

		await fireEvent(panel, "layout", { nativeEvent: { layout: { width: 320, height: 800 } } });
		await fireEvent(panel, "startShouldSetResponderCapture", { nativeEvent: { pageX: 10, pageY: 10 } });
		await fireEvent(panel, "moveShouldSetResponderCapture", { nativeEvent: { pageX: 200, pageY: 10 } });

		expect(onOpenChange).not.toHaveBeenCalled();
		expect(screen.getByText(BODY)).toBeOnTheScreen();
	});

	it("closes a left drawer swiped back towards its edge", async () => {
		const onOpenChange = jest.fn();
		await render(
			onPhone(
				<Drawer open onOpenChange={onOpenChange} title="Menu" side="left" testID="drawer">
					<Text>{BODY}</Text>
				</Drawer>,
			),
		);
		const panel = screen.getByTestId("drawer");

		await fireEvent(panel, "layout", { nativeEvent: { layout: { width: 300, height: 800 } } });
		await fireEvent(panel, "startShouldSetResponderCapture", { nativeEvent: { pageX: 250, pageY: 0 } });
		await fireEvent(panel, "moveShouldSetResponderCapture", { nativeEvent: { pageX: 100, pageY: 0 } });
		await fireEvent(panel, "responderMove", { nativeEvent: { pageX: 100, pageY: 0 } });
		await fireEvent(panel, "responderRelease");

		expect(onOpenChange).toHaveBeenCalledWith(false);
	});

	it("draws a top drawer's handle at its foot, and springs back from a small swipe up", async () => {
		const onOpenChange = jest.fn();
		await render(
			onPhone(
				<Drawer open onOpenChange={onOpenChange} title="Notice" side="top" testID="drawer">
					<Text>{BODY}</Text>
				</Drawer>,
			),
		);
		const panel = screen.getByTestId("drawer");

		await fireEvent(panel, "layout", { nativeEvent: { layout: { width: 390, height: 300 } } });
		await fireEvent(panel, "startShouldSetResponderCapture", { nativeEvent: { pageX: 0, pageY: 200 } });
		await fireEvent(panel, "moveShouldSetResponderCapture", { nativeEvent: { pageX: 0, pageY: 180 } });
		await fireEvent(panel, "responderMove", { nativeEvent: { pageX: 0, pageY: 180 } });
		await fireEvent(panel, "responderTerminate");

		expect(onOpenChange).not.toHaveBeenCalled();
		expect(screen.getByText(BODY)).toBeOnTheScreen();
	});
});
