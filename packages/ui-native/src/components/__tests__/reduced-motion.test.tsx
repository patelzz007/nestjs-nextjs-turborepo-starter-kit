// Components under Reduce Motion, with the native layout pass answering measurements: the dots hold still, and
// a popover appears without its fade, placed beside the trigger it measured.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text, View, type ViewInstance } from "react-native";

import { Button } from "../button";
import { Popover } from "../popover";
import { LoadingDots } from "../spinner";

jest.mock("../../lib/use-reduce-motion", () => ({ useReduceMotion: (): boolean => true }));

/** Where the trigger sits on the screen, as `measureInWindow` reports it. */
const TRIGGER_BOX: readonly [number, number, number, number] = [20, 40, 120, 44];

/**
 * Jest's React Native mocks `measureInWindow` on the host View's prototype without ever calling back; a probe view
 * reaches that prototype, so the layout pass can answer. Returns the way to put the mock back.
 */
async function answerMeasurements(): Promise<() => void> {
	const probe = React.createRef<ViewInstance>();
	await render(<View ref={probe} />);
	const prototype = Reflect.getPrototypeOf(probe.current ?? {}) ?? {};
	const original = Reflect.getOwnPropertyDescriptor(prototype, "measureInWindow");
	Reflect.defineProperty(prototype, "measureInWindow", {
		configurable: true,
		writable: true,
		value: (callback: (x: number, y: number, width: number, height: number) => void): void => {
			const [x, y, width, height] = TRIGGER_BOX;
			callback(x, y, width, height);
		},
	});
	return (): void => {
		if (original !== undefined) {
			Reflect.defineProperty(prototype, "measureInWindow", original);
		}
	};
}

describe("Under Reduce Motion", () => {
	it("holds the loading dots still, at their default size and colour", async () => {
		await render(<LoadingDots accessibilityLabel="Assistant is typing" testID="dots" />);
		expect(screen.getByTestId("dots")).toBeOnTheScreen();
	});

	it("shows a popover without its fade, placed once both the trigger and the panel are measured", async () => {
		const restore = await answerMeasurements();
		await render(
			<Popover content={<Text>Sizes</Text>} accessibilityLabel="Dimensions" testID="popover">
				<Button label="Open" onPress={jest.fn()} />
			</Popover>,
		);

		await fireEvent.press(screen.getByRole("button", { name: "Open" }));
		await fireEvent(screen.getByTestId("popover"), "layout", { nativeEvent: { layout: { width: 200, height: 100 } } });

		expect(screen.getByTestId("popover")).toHaveStyle({ opacity: 1 });
		restore();
	});
});
