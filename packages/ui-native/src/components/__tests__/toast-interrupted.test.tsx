// A toast whose exit animation is cut short (shown again before it finished leaving) does not report it left; a
// toast also measures its own height for the swipe.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { PanResponder, type PanResponderCallbacks, type PanResponderInstance } from "react-native";
import type * as Reanimated from "react-native-reanimated";

import { Toast } from "../toast";

jest.mock("react-native-reanimated", () => {
	const actual = jest.requireActual<typeof Reanimated>("react-native-reanimated");
	return {
		...actual,
		__esModule: true,
		// Every timing is interrupted before it ends.
		withTiming: (toValue: number, _config: object, callback?: (finished?: boolean) => void): number => {
			callback?.(false);
			return toValue;
		},
	};
});

describe("Toast, interrupted", () => {
	afterEach((): void => {
		jest.restoreAllMocks();
	});

	it("does not report it left when its exit was cut short, and measures its own height", async () => {
		// RNTL delivers even a layout only to a view whose responder would take a touch with no gesture at all, which
		// the toast's swipe declines (a device always delivers it). The swipe is made to take one, as nothing here swipes.
		const create = PanResponder.create.bind(PanResponder);
		jest
			.spyOn(PanResponder, "create")
			.mockImplementation((config: PanResponderCallbacks): PanResponderInstance => create({ ...config, onStartShouldSetPanResponder: (): boolean => true }));
		const onLeft = jest.fn();
		const view = await render(
			<Toast tone="info" message="Synced." durationMs={null} offscreenOffset={100} leaving={false} onDismiss={jest.fn()} onLeft={onLeft} testID="toast" />,
		);
		await fireEvent(screen.getByTestId("toast"), "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 56 } } });

		await view.rerender(<Toast tone="info" message="Synced." durationMs={null} offscreenOffset={100} leaving onDismiss={jest.fn()} onLeft={onLeft} testID="toast" />);

		expect(onLeft).not.toHaveBeenCalled();
	});
});
